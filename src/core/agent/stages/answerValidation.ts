import type { TypedScope } from 'footprintjs';
import {
  claimChecksOf,
  evidenceCheckOf,
  executeAnswerValidation,
  type AnswerCheck,
  type ResolvedAnswerValidation,
  type AnswerValidationReport,
} from '../../../answer-validation/index.js';
import { validationRoute, type ValidationPrecheck } from './validationCandidate.js';
import { parserHistory } from '../../../answer-validation/parserHistory.js';
import { canRecordSourceLinkPath } from '../../../redaction/runRedaction.js';
import { servedRun } from '../../../answer-validation/verification/fields/live.js';
import { ledgerAtCheck } from '../../../answer-validation/toolLedger.js';
import type { ArtifactStore } from '../../../artifacts/types.js';
import type { OutputSchemaParser } from '../../../answer-validation/outputSchema.js';
import type { DeclaredClaim } from '../../../integrity/unsupported-claim/check.js';
import type { AgentState } from '../types.js';
import {
  renderNegativeCandidate,
  reportWithNegatives,
  type NegativeDeliveryConfig,
} from '../negativeClaims/delivery.js';
import { observeNegativeProse } from '../negativeClaims/prose.js';
import { recordFindings } from '../findings/ledger.js';
import { negativeRecordOf } from '../negativeClaims/capture.js';
import { overclaimCheckOf, type NegativeOverclaim } from '../negativeClaims/overclaims.js';
import { prepareNegativeCorrection } from '../negativeClaims/recheck.js';
import type { ResolvedNegativeClaimPhrases } from '../../../integrity/negative-claim/phrases.js';
import { selectDeliveredAnswerEvidence, takeAnswerEvidence } from './answerEvidence.js';
import type { RouteBranch } from './route.js';
import { announceHeld, holdRouteAnnouncement } from './routeAnnouncement.js';

/** Wrap only the configured agent's terminal decision, in the outer scope.
 * The final branch can consume the verdict, while snapshots retain its owner.
 * A refusal stops before conversation capture and memory writes — stopped by
 * the final branch's guard (`prepareFinal.ts` · `withheldByValidation`), not
 * by a break here: a decider that breaks ends the chart with the branch name
 * as its result, and a composition mounting the chart took `'final'` for the
 * agent's answer. Routed on, the chart ends with no answer and the verdict in
 * its state (`core/terminalVerdict.ts`).
 *
 * `claims` is the agent's `.claims()` contract, read only when
 * `config.agentChecks` lists `'claims'` (refused here without one, so a listed
 * check can never silently judge nothing). */
export function withAnswerValidation(
  decide: (scope: TypedScope<AgentState>) => RouteBranch | Promise<RouteBranch>,
  config: ResolvedAnswerValidation,
  parser: OutputSchemaParser<unknown> | undefined,
  store: ArtifactStore | undefined,
  hasOutstandingConsent: () => boolean,
  nativeOutput = false,
  claims?: readonly DeclaredClaim[],
  negatives?: {
    readonly config: NegativeDeliveryConfig;
    readonly applicationValidation: boolean;
    readonly runId: () => string;
    readonly phrases?: ResolvedNegativeClaimPhrases;
  },
  precheck?: ValidationPrecheck,
): (scope: TypedScope<AgentState>) => Promise<RouteBranch> {
  if (parser === undefined) {
    throw new Error('Agent.answerValidation requires .outputSchema(parser).');
  }
  const declaredClaims = claims ?? [];
  if (config.agentChecks.includes('claims') && declaredClaims.length === 0) {
    throw new Error("Agent.answerValidation({ agentChecks: ['claims'] }) requires .claims().");
  }
  // Reserve agent-owned row identities even when the app listed no checks.
  // An app validator cannot mint the checker's own evidence verdicts.
  const effectiveConfig: ResolvedAnswerValidation =
    negatives === undefined || config.agentChecks.includes('negative-claims')
      ? config
      : { ...config, agentChecks: [...config.agentChecks, 'negative-claims'] };
  const validated = async (scope: TypedScope<AgentState>): Promise<RouteBranch> => {
    // Even a provider that ignores the no-tools repair request cannot dispatch.
    if (negatives !== undefined && scope.toolsOffAfterRevision === true)
      scope.llmLatestToolCalls = [];
    const { branch, draft } = await validationRoute(
      scope,
      parser,
      config.limits.maxCandidateBytes,
      precheck,
      decide,
    );
    if (branch !== 'final') return branch;
    // `strategy: 'native'` only (read only then, so other agents keep their
    // bytes): an answer whose attempt the Route decider failed on a provider
    // stop ('refusal', 'max_tokens') may still parse — it is not schema-accepted.
    const nativeStop = nativeOutput ? scope.outputContractUnmet?.stopReason : undefined;
    const priorRefusal =
      scope.messageDeniedReason !== undefined ||
      scope.unsupportedValues?.refused === true ||
      hasOutstandingConsent() ||
      nativeStop !== undefined;
    if (priorRefusal) {
      const report: AnswerValidationReport = {
        validatorId: config.id,
        validatorVersion: config.version,
        mode: config.mode,
        status: 'unverified',
        checked: 0,
        failed: 0,
        unreachable: 0,
        notApplicable: 0,
        checks: [],
        resolvedRefs: [],
        schemaAccepted: false,
        reason: nativeStop !== undefined ? `provider-stop:${nativeStop}` : 'prior-refusal',
      };
      scope.answerValidation = report;
      // A provider stop is the schema's verdict, not a refusal by a rule: it
      // withholds only in `enforce` — `observe` hands the answer back with
      // the report, as the same agent without validation would.
      if (nativeStop === undefined || config.mode === 'enforce') {
        scope.answerValidationBlocked = true;
      }
      return 'final';
    }
    const before = scope.llmLatestContent;
    let raw = before;
    let parsed: { value: unknown; elapsed: number } | null | undefined = draft
      ? { value: draft.result.value, elapsed: draft.result.elapsed }
      : null;
    let prepared: ReturnType<typeof renderNegativeCandidate> | undefined;
    let declarations: readonly NegativeOverclaim[] | undefined;
    if (negatives !== undefined) {
      const record = negativeRecordOf(scope, negatives.runId());
      try {
        if (!parsed) throw new Error('No admitted negative candidate.');
        const candidate = parsed.value;
        prepared = renderNegativeCandidate(
          candidate,
          negatives.config,
          record,
          (call) =>
            scope.negativeClaimState?.calls.find((c) => c.resultId === call.resultId)
              ?.trustedContext === true && record.ledgerComplete,
        );
        const overclaims =
          scope.negativeClaimState?.overclaims.filter((row) => row.turn === record.turn) ?? [];
        if (overclaims.length > 0) {
          declarations = overclaims;
          // The body and event keep the established one diagnostic per tool.
          const tools = [...new Set(overclaims.map((row) => row.tool))];
          prepared.answer = {
            ...prepared.answer,
            checks: [...prepared.answer.checks, ...tools.map(overclaimCheckOf)],
          };
        }
        if (
          prepared.correction &&
          prepareNegativeCorrection(scope, record, negatives.config.field)
        ) {
          announceHeld(scope, {
            chosen: 'negative-recheck',
            rationale: NEGATIVE_RECHECK_RATIONALE,
            reasons: prepared.correctionReasons,
          });
          return 'negative-recheck';
        }
        // No correction: the decider's own announcement stands, said now.
        announceHeld(scope);
        // Observe the model's original strings, never the statements just composed
        // by the library. Rejected correction drafts return before this writer.
        const prose = observeNegativeProse(
          candidate,
          record,
          negatives.config.field,
          negatives.phrases,
        );
        recordFindings(
          scope,
          prose.map((row) => ({ ...row, iteration: scope.iteration })),
          { turn: record.turn },
        );
        if (prose.length > 0 && prepared.answer.delivery === 'as-checked') {
          prepared.answer = { ...prepared.answer, delivery: 'recorded' };
        }
        raw = JSON.stringify(prepared.candidate);
        parsed = undefined;
        scope.answerNegatives = prepared.answer;
      } catch {
        announceHeld(scope);
        // The app's parser was already invoked once; do not repeat a stateful parser.
        parsed = null;
      }
    }
    const identity = scope.runIdentity;
    const live = servedRun(scope);
    if (live?.needsRestore) {
      live.restore(
        scope.searchResumePin,
        scope.verificationPlanPin,
        scope.$getValue('coverageDeclared'),
        scope.$getValue('history'),
      );
    }
    live?.search?.record(scope.$getValue('coverageDeclared'));
    const result = await executeAnswerValidation(
      raw,
      { parse: (value) => value },
      effectiveConfig,
      store,
      {
        conversationId: identity.conversationId,
        ...(identity.tenant !== undefined && { tenant: identity.tenant }),
        ...(identity.principal !== undefined && { principal: identity.principal }),
      },
      scope.$getEnv().signal,
      // This run's own ledger, read off its own state at the moment of the
      // check — never another run's, never a cached copy. Incomplete while a
      // call is open or the last reply's calls never went out (this is the
      // terminal branch, so they never will). `executeAnswerValidation`
      // detaches and freezes it before the check runs.
      ledgerAtCheck(scope.toolCallLedger, undispatchedCalls(scope)),
      agentRowsFor(scope, effectiveConfig, declaredClaims),
      live,
      parsed,
    );
    if (
      draft &&
      result.report.schemaAccepted &&
      canRecordSourceLinkPath(scope, ['llmLatestContent']) &&
      canRecordSourceLinkPath(scope, ['history']) &&
      canRecordSourceLinkPath(scope, ['outputAttempts']) &&
      canRecordSourceLinkPath(scope, ['answerValidation'])
    ) {
      const history = parserHistory(
        draft.attempt,
        draft.result.before,
        draft.result.value,
        result.report.checks,
        config,
        negatives?.config.field,
      );
      if (history) result.report = Object.freeze({ ...result.report, parserHistory: history });
    }
    if (negatives !== undefined) {
      const appAllows =
        !negatives.applicationValidation ||
        config.mode === 'observe' ||
        result.report.status === 'passed';
      const allowed =
        prepared !== undefined && prepared.allowed && appAllows && result.report.schemaAccepted;
      scope.answerValidation =
        prepared === undefined
          ? { ...result.report, delivery: 'fallback' }
          : reportWithNegatives(result.report, prepared.answer, allowed, declarations);
      if (!allowed) scope.answerValidationBlocked = true;
      else {
        const output = result.content ?? raw;
        scope.llmLatestContent = output;
        selectDeliveredAnswerEvidence(scope, output, before);
      }
      return 'final';
    }
    scope.answerValidation = result.report;
    if (config.mode === 'enforce' && result.report.status !== 'passed') {
      scope.answerValidationBlocked = true;
    } else {
      const output = result.content ?? scope.llmLatestContent;
      scope.llmLatestContent = output;
      selectDeliveredAnswerEvidence(scope, output, before);
    }
    return 'final';
  };
  if (negatives === undefined) return validated;
  // Typed negative claims can turn the decider's 'final' into 'negative-recheck', so its
  // announcement is held until the branch is known (`routeAnnouncement.ts`): one
  // `route_decided` per iteration, naming the branch the run took. Every other exit
  // (another branch, a prior refusal, a throw) says what the decider said.
  return async (scope) => {
    holdRouteAnnouncement(scope);
    try {
      return await validated(scope);
    } finally {
      announceHeld(scope);
    }
  };
}

/** The `route_decided` rationale for the one citation correction — composed by the library. */
const NEGATIVE_RECHECK_RATIONALE =
  'final answer cites a result that does not resolve — asking once for corrected citations, ' +
  'with the tools off';

/**
 * The rows of the agent's own checks this validation lists, every one judged
 * on the candidate it DELIVERS (`answer-validation/agentChecks.ts`) — after
 * every output transform, never the draft the Route decider judged. Reads
 * state only for a listed check: this Route stage's evidence judge, the claim
 * ledger for `'claims'`. `undefined` when nothing is listed.
 */
function agentRowsFor(
  scope: TypedScope<AgentState>,
  config: ResolvedAnswerValidation,
  claims: readonly DeclaredClaim[],
): ((candidate: unknown, canonical: string) => readonly AnswerCheck[]) | undefined {
  if (config.agentChecks.length === 0) return undefined;
  const listsEvidence = config.agentChecks.includes('names-and-numbers');
  const listsClaims = config.agentChecks.includes('claims');
  const judge = listsEvidence ? takeAnswerEvidence(scope) : undefined;
  const ledger = listsClaims ? [...(scope.claimFacts ?? [])] : [];
  const epoch = listsClaims ? (scope.iteration as number | undefined) ?? 0 : 0;
  // Fixed order — the Route decider's own: the evidence gate, then the claims.
  return (candidate, canonical) => [
    ...(listsEvidence ? [evidenceCheckOf(judge?.(canonical))] : []),
    ...(listsClaims ? claimChecksOf(claims, ledger, candidate, epoch) : []),
  ];
}

/** Calls the model asked for that the terminal branch will never dispatch:
 *  the last reply's (all but a forced-output strategy's own answer tool), or —
 *  on a wrapped-up turn, whose last reply was asked with the tools withheld —
 *  the cut-off reply's, which the route recorded on `stoppedEarly`. */
function undispatchedCalls(scope: TypedScope<AgentState>): number {
  const calls = scope.llmLatestToolCalls ?? [];
  const forced = scope.forcedOutputToolName;
  let count = 0;
  for (const call of calls) if (call?.name !== forced) count += 1;
  const cutOff = scope.stoppedEarly?.pendingToolCalls;
  return Math.max(count, typeof cutOff === 'number' ? cutOff : 0);
}
