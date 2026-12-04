import { callUnder } from '../../../lib/abort.js';
import { automaticReplayForbidden } from '../../../provider-contract/replaySafety.js';
import {
  ValidationFailure,
  MID_STREAM_KIND,
  type LLMCallFn,
  type OutputSchemaValidator,
} from './reliabilityExecution/contracts.js';
import { applyFeedback } from './reliabilityExecution/feedback.js';
export {
  ValidationFailure,
  MID_STREAM_KIND,
  type LLMCallFn,
  type OutputSchemaValidator,
} from './reliabilityExecution/contracts.js';
export {
  lastNValidationErrorsMatch,
  defaultStuckLoopRule,
} from './reliabilityExecution/stuckLoop.js';
/**
 * reliabilityExecution — the retry-loop helper invoked by `callLLM`
 * when `Agent.create(...).reliability(config)` is configured.
 *
 * Wraps a single-shot LLM call with rules-based reliability semantics:
 *
 *   PreCheck rules    → continue / fail-fast
 *     ↓
 *   provider call     → response | error
 *     ↓
 *   PostDecide rules  → ok / retry / retry-other / fallback / fail-fast
 *     ↓
 *   loop or commit
 *
 * The loop runs in JS within a SINGLE footprintjs stage execution. The
 * trace shows one CallLLM stage that internally retried N times. Richer
 * "every retry as a separate stage" tracing is the v2.11.6+ work via
 * `buildReliabilityGateChart` (which trades streaming support for
 * stage-level granularity).
 *
 * Streaming + reliability semantics — first-chunk arbitration:
 *   • Pre-first-chunk failures (connection, headers, breaker-open):
 *     full rule set fires (retry / retry-other / fallback / fail-fast).
 *   • Post-first-chunk failures (mid-stream): rules can ONLY emit
 *     `ok` (commit what we have) or `fail-fast`. Retry / retry-other /
 *     fallback are escalated to fail-fast with kind
 *     `'mid-stream-not-retryable'`. Matches LangChain's
 *     `RunnableWithFallbacks` first-chunk arbitration pattern.
 *
 * On fail-fast: writes `failKind` + `failPayload` to agent scope and calls `$break(reason)`. The
 * agent's main chart catches the break; `Agent.run()` translates it into a typed
 * `ReliabilityFailFastError` at the API boundary, after the run, from those scope fields — no
 * chart stage does it.
 *
 * Closure-local state (NOT scope):
 *   • `attempt`         — 1-indexed attempt counter
 *   • `providerIdx`     — index into the failover list
 *   • `breakerStates`   — per-provider breaker state (Map)
 *   • `attemptsPerProvider` — per-provider counter
 *
 * Why closure-local: this is one footprintjs stage execution. Putting
 * counters into scope would commit them across iterations of the
 * agent's outer ReAct loop, which is not the intent.
 */

import type { TypedScope } from 'footprintjs';
import type {
  LLMCallHooks,
  LLMProvider,
  LLMRequest,
  LLMResponse,
} from '../../../provider-contract/types.js';
import { isRequestRefusal } from '../../../provider-contract/requestRefusal.js';
import { replayAttempts } from '../../../resilience/replayAttempt.js';
import {
  CircuitOpenError,
  admitCall,
  initialBreakerState,
  nextProbeTime,
  recordFailure,
  recordSuccess,
  type BreakerState,
} from '../../../reliability/CircuitBreaker.js';
import { classifyError } from '../../../reliability/classifyError.js';
import type {
  ReliabilityConfig,
  ReliabilityRule,
  ReliabilityScope,
} from '../../../reliability/types.js';
import { typedEmit } from '../../../recorders/core/typedEmit.js';
import type { AgentState } from '../types.js';

/** The schema-failure message a governed run's public event carries in place of parser text. */
const WITHHELD_SCHEMA_FAILURE =
  'The draft failed the output schema; the output policy withholds its text.';

/**
 * Run the reliability retry loop. Returns the committed `LLMResponse`
 * on success; calls `scope.$break(reason)` and returns `undefined` on
 * fail-fast (caller short-circuits when undefined is returned).
 */
export async function executeWithReliability(
  scope: TypedScope<AgentState>,
  request: LLMRequest,
  config: ReliabilityConfig,
  defaultProvider: LLMProvider,
  defaultProviderName: string,
  defaultModel: string,
  callFn: LLMCallFn,
  /** v2.13 — optional output-schema validator. When supplied, the loop
   *  invokes it after every successful LLM call WHERE
   *  `response.toolCalls.length === 0` (final-answer turn). Throws of
   *  type `ValidationFailure` signal schema-fail and route via
   *  PostDecide rules. Caller is responsible for guarding tool-call
   *  turns; this helper assumes the validator is already gated. */
  postValidate?: OutputSchemaValidator,
  /** An output policy governs delivery: a draft that fails the schema has
   *  not passed output admission, so its text — `rawOutput`, and the parser's
   *  message, which can quote it (`JSON.parse` does) — stays off the public
   *  event stream. Rules still read it on `validationError`. */
  options?: {
    readonly withholdDraftContent?: true;
    readonly providerHooks?: LLMCallHooks;
    /** Call-scoped policy cancellation shares the run's retry/fallback boundary. */
    readonly signal?: AbortSignal;
    /** Observe a callback transport boundary before it runs; accept only after success. */
    readonly prepareFallback?: (request: LLMRequest) => () => void;
    /** A provider refusal must reach the caller's terminal judge unchanged,
     * before a parser or retry rule can turn it into a corrective call. */
    readonly isTerminalRefusal?: (response: LLMResponse) => boolean;
  },
): Promise<LLMResponse | undefined> {
  // v2.13 — mutable so feedbackForLLM can append ephemeral messages
  // before retry. The reliabilityScope() helper captures `request` by
  // reference; reassignment makes the next iteration's call see the
  // updated messages array WITHOUT mutating the original (we always
  // construct a new request object in applyFeedback below).
  const attempts = replayAttempts(request, options?.providerHooks);
  const preRules = config.preCheck ?? [];
  const postRules = config.postDecide ?? [];
  const providers = config.providers ?? [];
  const breakerConfig = config.circuitBreaker;
  const fallbackFn = config.fallback;

  const withholdDraft = options?.withholdDraftContent === true;
  // The error text a PUBLIC event may carry. A schema failure's message is
  // parser text about the draft, so it is withheld with the draft.
  const withholdsDraft = (error: Error): boolean =>
    withholdDraft && error instanceof ValidationFailure;
  const publicErrorMessage = (): { errorMessage?: string } =>
    lastError === undefined || withholdsDraft(lastError) ? {} : { errorMessage: lastError.message };

  // An abort is the CALLER cancelling the run — not a provider failure and
  // never a fail-fast. Once the run's signal has fired the loop leaves at its
  // next step: an error the cancelled call threw is rethrown as it came (never
  // classified, never handed to a rule — a retry rule would re-ask a cancelled
  // run — never counted against a breaker), and a call that returned anyway is
  // not judged, retried or recorded. No `fail_fast` event, no record.
  const signal = options?.signal ?? scope.$getEnv().signal;
  const aborted = (): boolean => signal?.aborted === true;

  // Closure-local state — see header comment for rationale.
  let attempt = 0;
  let providerIdx = 0;
  let firstChunkSeen = false;
  const breakerStates: Record<string, BreakerState> = {};
  const attemptsPerProvider: Record<string, number> = {};
  // v2.13 — accumulating output-schema validation history. Pushed on every
  // schema-fail outcome; rules read it via scope.validationErrorHistory.
  const validationErrorHistory: string[] = [];
  // v2.13 — current attempt's validation error detail (overwritten each loop).
  let lastValidationError: ReliabilityScope['validationError'];

  // Helper: build the reliability scope view rules read.
  const reliabilityScope = (): ReliabilityScope => {
    const currentProvider = providerEntry().name;
    return {
      request: attempts.request,
      providersCount: providers.length,
      hasFallback: fallbackFn !== undefined,
      attempt,
      providerIdx,
      currentProvider,
      canSwitchProvider: providerIdx < providers.length - 1,
      response: lastResponse,
      error: lastError,
      errorKind: lastErrorKind,
      latencyMs: lastLatencyMs,
      ...(lastValidationError !== undefined && { validationError: lastValidationError }),
      validationErrorHistory,
      attemptsPerProvider,
      breakerStates,
    };
  };

  // Pick provider for current attempt — failover list if configured,
  // else the agent's default provider.
  const providerEntry = (): { name: string; provider: LLMProvider; model: string } => {
    if (providers.length > 0) {
      const entry = providers[providerIdx];
      if (entry) return entry;
    }
    return { name: defaultProviderName, provider: defaultProvider, model: defaultModel };
  };

  // Helper: build failPayload + write scope + emit + break.
  const failFast = (phase: 'pre-check' | 'post-decide', kind: string, label: string): undefined => {
    const cur = providerEntry();
    const payload: ReliabilityScope['failPayload'] = {
      phase,
      attempt,
      providerUsed: cur.name,
      errorKind: lastErrorKind,
      ...publicErrorMessage(),
    };
    const reason = `reliability-${phase}: ${label}`;
    // Typed writes via the live TypedScope<AgentState> — the
    // reliabilityFail* fields are declared on AgentState, so no unsafe
    // cast is needed. Durable scope is the courier across the $break to
    // Agent.run()'s typed-error throw at the API boundary.
    scope.reliabilityFailKind = kind;
    scope.reliabilityFailPayload = payload;
    scope.reliabilityFailReason = reason;
    if (lastError !== undefined) {
      // Store the originating error as plain strings — Error instances
      // don't round-trip cleanly through scope's structuredClone. The
      // Agent.run() boundary reconstructs a new Error from these for
      // ReliabilityFailFastError.cause; consumer's `instanceof` checks
      // get a stable Error subclass without us needing to preserve the
      // exact prototype.
      // Under an output policy a schema failure's message quotes a draft that
      // never passed admission, so the error the caller catches (and the
      // record) carries the fixed sentence instead.
      scope.reliabilityFailCauseMessage = withholdsDraft(lastError)
        ? WITHHELD_SCHEMA_FAILURE
        : lastError.message;
      scope.reliabilityFailCauseName = lastError.name;
    }
    typedEmit(scope, 'agentfootprint.reliability.fail_fast', {
      phase,
      kind,
      label,
      attempt,
      providerUsed: cur.name,
      errorKind: lastErrorKind,
      ...publicErrorMessage(),
    });
    scope.$break(reason);
    return undefined;
  };

  // Mutable per-attempt state. Outside the loop so reliabilityScope() can read.
  let lastResponse: LLMResponse | undefined;
  let lastError: Error | undefined;
  let lastErrorKind: ReliabilityScope['errorKind'] = 'ok';
  let lastLatencyMs = 0;
  // Recovery tracking (telemetry-only, closure-local like attempt/breakerStates
  // — NOT scope, so it never enters the commitLog). Set when we retry after a
  // failure; read on the next success to fire reliability.recovered. Counts the
  // failures that preceded recovery for the event payload.
  let priorFailures = 0;
  let pendingRecoveryVia: 'retry' | 'retry-other' | 'fallback' | undefined;
  let pendingRecoveryErrorKind: ReliabilityScope['errorKind'] = 'ok';

  // We DON'T use footprintjs `decide()` here — its predicates bind
  // to the active agent scope via TypedScope, but our `ReliabilityRule`
  // predicates take the synthesized `ReliabilityScope` view (a closure-
  // local projection over the retry-loop's mutable state). Iterate
  // rules manually instead. The `decide()` import is kept available
  // for `buildReliabilityGateChart` which DOES use it via subflows.
  const evalRules = (
    rules: readonly ReliabilityRule[],
    fallback: string,
  ): { branch: string; matched?: ReliabilityRule } => {
    const sv = reliabilityScope();
    for (const rule of rules) {
      try {
        if (rule.when(sv)) return { branch: rule.then, matched: rule };
      } catch {
        // Predicate threw — skip this rule. Per ReliabilityRule
        // contract predicates should be pure; treat throws as no-match.
      }
    }
    return { branch: fallback };
  };

  if (preRules.length > 0) {
    const pre = evalRules(preRules, 'continue');
    if (aborted()) throw signal?.reason;
    if (pre.branch === 'fail-fast') {
      const kind = pre.matched?.kind ?? 'pre-check-failed';
      const label = pre.matched?.label ?? kind;
      return failFast('pre-check', kind, label);
    }
  }

  // ─── Retry loop ─────────────────────────────────────────────────
  // Hard upper bound prevents pathological rule sets from looping forever.
  // Most consumer rules cap retry at 3-5 via `attempt < N` predicates;
  // this is just a safety net.
  const MAX_LOOP = 50;
  for (let loop = 0; loop < MAX_LOOP; loop++) {
    if (aborted()) throw signal?.reason;
    const cur = providerEntry();

    // Breaker check (pure): admit + transition based on cooldown.
    if (breakerConfig !== undefined) {
      const current = breakerStates[cur.name] ?? initialBreakerState();
      const { admitted, nextState } = admitCall(current, breakerConfig);
      breakerStates[cur.name] = nextState;
      if (!admitted) {
        lastError = new CircuitOpenError(
          cur.name,
          nextState.lastErrorMessage,
          nextProbeTime(nextState, breakerConfig),
        );
        lastErrorKind = 'circuit-open';
        lastResponse = undefined;
        // Skip the call; jump straight to PostDecide so rules can
        // route on errorKind === 'circuit-open'.
      }
    }

    // Fire the actual call (unless breaker pre-emptied above).
    if (lastErrorKind !== 'circuit-open') {
      const t0 = Date.now();
      // Reset per-attempt validation state (overwritten below if this
      // attempt produces a schema-fail).
      lastValidationError = undefined;
      try {
        if (attempts.request.model !== cur.model)
          attempts.replaceRequest({ ...attempts.request, model: cur.model });
        const response = await callFn(attempts.request, {
          provider: cur.provider,
          ...(providers.length > 0 && { providerIndex: providerIdx }),
          providerHooks: attempts.hooks,
          onFirstChunk: () => {
            firstChunkSeen = true;
          },
        });
        if (aborted()) throw signal?.reason;
        if (options?.isTerminalRefusal?.(response) === true) {
          return attempts.response(response);
        }
        // v2.13 — output-schema validation. MUST-FIX #1: only validate
        // on terminal turns (no toolCalls). Tool-call turns aren't
        // final answers; validating them would be premature.
        if (
          postValidate !== undefined &&
          (response.toolCalls === undefined || response.toolCalls.length === 0)
        ) {
          try {
            postValidate(response);
            // Validation passed — fall through to success branch.
            lastResponse = response;
            lastError = undefined;
            lastErrorKind = 'ok';
          } catch (vErr) {
            // Validation failed — treat as schema-fail. Capture detail
            // for the typed event and for rules that read scope.validationError.
            const vfailure =
              vErr instanceof ValidationFailure
                ? vErr
                : new ValidationFailure({
                    message: vErr instanceof Error ? vErr.message : String(vErr),
                    stage: 'schema-validate',
                  });
            lastResponse = undefined;
            lastError = vfailure;
            lastErrorKind = 'schema-fail';
            lastValidationError = {
              message: vfailure.message,
              ...(vfailure.path !== undefined && { path: vfailure.path }),
              ...(vfailure.rawOutput !== undefined && { rawOutput: vfailure.rawOutput }),
            };
            validationErrorHistory.push(vfailure.message);
            // MUST-FIX #2: emit the typed event BEFORE PostDecide runs,
            // so observability sees the failure even if a buggy rule
            // routes to fail-fast or swallows it.
            // MUST-FIX #3: payload includes attempt + cumulativeRetries.
            typedEmit(scope, 'agentfootprint.agent.output_schema_validation_failed', {
              ...(withholdDraft
                ? { message: WITHHELD_SCHEMA_FAILURE, draftWithheld: true as const }
                : {
                    message: vfailure.message,
                    ...(vfailure.rawOutput !== undefined && { rawOutput: vfailure.rawOutput }),
                  }),
              stage: vfailure.stage,
              ...(vfailure.path !== undefined && { path: vfailure.path }),
              attempt: attempt + 1, // 1-indexed; bump happens in finally
              cumulativeRetries: validationErrorHistory.length,
            });
            // Validation-fail does NOT count toward circuit-breaker
            // failures — the provider call itself succeeded.
          }
        } else {
          // No validator configured, OR a tool-call turn (non-terminal).
          lastResponse = response;
          lastError = undefined;
          lastErrorKind = 'ok';
        }
        if (lastErrorKind === 'ok' && breakerConfig !== undefined) {
          breakerStates[cur.name] = recordSuccess(
            breakerStates[cur.name] ?? initialBreakerState(),
            breakerConfig,
          );
        }
      } catch (err) {
        if (aborted()) throw err;
        if (isRequestRefusal(err) || automaticReplayForbidden(err)) throw err;
        lastResponse = undefined;
        lastError = err instanceof Error ? err : new Error(String(err));
        lastErrorKind = classifyError(err);
        if (breakerConfig !== undefined && !(err instanceof CircuitOpenError)) {
          breakerStates[cur.name] = recordFailure(
            breakerStates[cur.name] ?? initialBreakerState(),
            err,
            breakerConfig,
          );
        }
      } finally {
        lastLatencyMs = Date.now() - t0;
        attemptsPerProvider[cur.name] = (attemptsPerProvider[cur.name] ?? 0) + 1;
        attempt += 1;
      }
    }

    // PostDecide
    let postBranch = 'ok';
    let matchedRule: ReliabilityRule | undefined;
    if (postRules.length > 0) {
      const post = evalRules(postRules, lastError === undefined ? 'ok' : 'fail-fast');
      postBranch = post.branch;
      matchedRule = post.matched;
    } else if (lastError !== undefined) {
      // No postDecide rules + error → default fail-fast.
      postBranch = 'fail-fast';
    }

    if (aborted()) throw signal?.reason;

    // First-chunk arbitration: post-first-chunk only `ok` and
    // `fail-fast` are honored. Other decisions escalate to fail-fast
    // with the mid-stream-not-retryable kind. This matches the
    // LangChain RunnableWithFallbacks pattern documented in the
    // streaming-vs-reliability design memo.
    if (firstChunkSeen && postBranch !== 'ok' && postBranch !== 'fail-fast') {
      return failFast(
        'post-decide',
        MID_STREAM_KIND,
        `mid-stream failure not retryable (rule wanted '${postBranch}')`,
      );
    }

    if (postBranch === 'ok') {
      // Success exit. lastResponse is the committed value.
      if (lastResponse !== undefined) {
        // Self-healed after ≥1 failed attempt → fire reliability.recovered
        // so Lens/telemetry can show the loop recovered (vs a clean first try).
        if (pendingRecoveryVia !== undefined) {
          typedEmit(scope, 'agentfootprint.reliability.recovered', {
            attempt,
            recoveredVia: pendingRecoveryVia,
            priorFailures,
            errorKind: pendingRecoveryErrorKind,
          });
        }
        return attempts.response(lastResponse);
      }
      // 'ok' with no response is misconfiguration; fall through to
      // fail-fast as a defensive default.
      return failFast('post-decide', 'no-response', 'rule said ok but no response captured');
    }

    if (postBranch === 'fail-fast') {
      const kind = matchedRule?.kind ?? lastErrorKind;
      const label = matchedRule?.label ?? matchedRule?.kind ?? lastErrorKind;
      return failFast('post-decide', kind, label);
    }

    if (postBranch === 'retry') {
      // v2.13 — when the matched rule supplies `feedbackForLLM`, append
      // it as an ephemeral user message before the next iteration so
      // the LLM sees the validation hint. The ephemeral marker keeps
      // it out of scope.history / memory writes — visible in the
      // request, not persisted long-term.
      if (matchedRule?.feedbackForLLM !== undefined) {
        attempts.replaceRequest(
          await applyFeedback(attempts.request, matchedRule.feedbackForLLM, reliabilityScope()),
        );
      }
      // Per-attempt visibility: same-provider retry. fromProvider ===
      // toProvider here (no failover). Record recovery context so the next
      // success can fire reliability.recovered.
      priorFailures += 1;
      pendingRecoveryVia = 'retry';
      pendingRecoveryErrorKind = lastErrorKind;
      typedEmit(scope, 'agentfootprint.reliability.retried', {
        attempt,
        action: 'retry',
        errorKind: lastErrorKind,
        ...publicErrorMessage(),
        fromProvider: cur.name,
        toProvider: cur.name,
      });
      // Loop continues; attempt was already bumped in finally.
      continue;
    }

    if (postBranch === 'retry-other') {
      // Same feedback application for retry-other — the new provider
      // sees the same accumulated context.
      if (matchedRule?.feedbackForLLM !== undefined) {
        attempts.replaceRequest(
          await applyFeedback(attempts.request, matchedRule.feedbackForLLM, reliabilityScope()),
        );
      }
      providerIdx += 1;
      if (providerIdx >= Math.max(providers.length, 1)) {
        // Walked past the last provider — convert to fail-fast.
        return failFast(
          'post-decide',
          'no-more-providers',
          'retry-other requested but no more providers',
        );
      }
      // The next call receives the selected provider and model, not just a
      // changed telemetry label. Report only the switch actually selected.
      priorFailures += 1;
      pendingRecoveryVia = 'retry-other';
      pendingRecoveryErrorKind = lastErrorKind;
      typedEmit(scope, 'agentfootprint.reliability.retried', {
        attempt,
        action: 'retry-other',
        errorKind: lastErrorKind,
        ...publicErrorMessage(),
        fromProvider: cur.name,
        toProvider: providerEntry().name,
      });
      continue;
    }

    if (postBranch === 'fallback') {
      if (!fallbackFn) {
        return failFast(
          'post-decide',
          'fallback-not-configured',
          'rule wanted fallback but no fallback fn provided',
        );
      }
      try {
        const acceptFallback = options?.prepareFallback?.(attempts.request);
        if (aborted()) throw signal?.reason;
        const repaired =
          options?.signal === undefined
            ? await fallbackFn(attempts.request, lastError)
            : await callUnder(attempts.request, signal, (request) =>
                fallbackFn(request, lastError),
              );
        if (aborted()) throw signal?.reason;
        acceptFallback?.();
        // Successful fallback IS a recovery — the failure that triggered
        // it counts toward priorFailures. Fire reliability.recovered then
        // commit and exit.
        priorFailures += 1;
        typedEmit(scope, 'agentfootprint.reliability.recovered', {
          attempt,
          recoveredVia: 'fallback',
          priorFailures,
          errorKind: lastErrorKind,
        });
        return attempts.response(repaired);
      } catch (fallbackErr) {
        if (aborted()) throw fallbackErr;
        if (isRequestRefusal(fallbackErr) || automaticReplayForbidden(fallbackErr))
          throw fallbackErr;
        // Fallback threw — re-classify and let next iteration's
        // post-decide rules route on the new error.
        lastError = fallbackErr instanceof Error ? fallbackErr : new Error(String(fallbackErr));
        lastErrorKind = classifyError(fallbackErr);
        lastResponse = undefined;
        continue;
      }
    }

    // Unknown branch — fail-fast as a defensive default.
    return failFast('post-decide', 'unknown-branch', `unknown decision '${postBranch}'`);
  }

  // Hit the safety cap.
  return failFast(
    'post-decide',
    'max-loop-exceeded',
    `reliability loop exceeded ${MAX_LOOP} iterations`,
  );
}
