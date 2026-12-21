/**
 * evidenceRecheck — the branch that asks again when the answer states values
 * no tool result carried (9.35.0).
 *
 * Mounted as a branch of the Route decider, and only on an agent that opted
 * into `.namesAndNumbersFromEvidence({ posture: 'guard' | 'rails' })`. It
 * carries `{ loopTo }` to the same target the `tool-calls` branch loops to —
 * the SchemaRetry mechanism verbatim: a correction is not a special mode, it
 * is one more ordinary turn of the ReAct loop, with its own `iteration_start`
 * / `llm_start` / `llm_end` bracket and its own `cost.tick` against
 * `costBudget`. The model can spend that turn calling the tool that would
 * actually produce the value, because it is a real turn and the tools are
 * still on the wire — EXCEPT under an enforcing answer validation
 * (`gate.toolsOffAfterRevision`): there the answer may yet be withheld, so a revision must
 * not run a tool that writes or sends again (a second refund). The library
 * cannot tell a tool that only reads, so the rest of the run calls none
 * (`AgentState.toolsOffAfterRevision`): the revision answers from what was
 * already read.
 *
 * Recovery is one request-scoped system instruction. The rejected draft stays
 * on the actual call record and in the quoted recovery carrier, never as a
 * fake assistant/user conversation. At most one revision per turn.
 *
 * Pure function apart from its resolved config — no Agent class state.
 */

import type { TypedScope } from 'footprintjs';
import type { LLMMessage, LLMToolSchema } from '../../../provider-contract/types.js';
import { typedEmit } from '../../../recorders/core/typedEmit.js';
import { MAX_REPORTED_VALUES } from '../evidence/gate.js';
import { buildEvidenceRecovery } from '../evidence/recovery.js';
import { rememberDisputes } from '../findings/prior.js';
import { copyScriptsVerdict } from '../scripts/match.js';
import type { ResolvedEvidenceGate, UnsupportedValue } from '../evidence/types.js';
import { findStagedRefs } from '../stagedRefs.js';
import type { AgentState } from '../types.js';

/**
 * The staged-refs join's build-time half, threaded only when at least one
 * registered tool declares `wants` (the `toolGrounding` law: absent means the
 * stage reads no new scope key and the correction keeps its exact bytes).
 */
export interface EvidenceStagedRefsDeps {
  /** Harvested `Tool.wants` — tool name → the kinds it spends. */
  readonly toolWants: ReadonlyMap<string, readonly string[]>;
  /** The static tool-schema names, late-bound (the `toolSchemas` getter
   *  pattern) — the fallback before the tools slot has written
   *  `dynamicToolSchemas`. */
  readonly staticToolNames: () => readonly string[];
}

/**
 * Build the recheck stage. The decider already found the values and wrote the
 * carrier immediately before routing here — this stage does the work of asking.
 *
 * `stagedRefs` (optional): when this turn holds placed artifact tickets a
 * currently-served `wants` tool can spend, the correction names the refs and
 * the spender tool — the route to a grounded number, not just the demand for
 * one. The revision-asked event carries the same facts, additively.
 */
export function buildEvidenceRecheckStage(
  gate: ResolvedEvidenceGate,
  stagedRefs?: EvidenceStagedRefsDeps,
): (scope: TypedScope<AgentState>) => void {
  // An enforcing answer validation governs delivery: the revision and every
  // later call of the run are served no tools, and none is dispatched.
  const withholdTools = gate.toolsOffAfterRevision === true;
  return (scope) => {
    const pending = scope.evidenceUnsupported;
    const timeClaim = gate.timeClaim && scope.timeScope?.[0];
    if (
      pending === undefined ||
      (pending.values.length === 0 && timeClaim?.status !== 'overclaim')
    ) {
      // Unreachable through the decider, which writes the carrier immediately
      // before routing here. Returning quietly rather than throwing keeps a
      // hand-built chart that mounts this branch without the decider from
      // taking down a run (the SchemaRetry discipline).
      return;
    }

    const iteration = scope.iteration as number;
    const values = [...pending.values] as UnsupportedValue[];
    const flaggedAnswer = scope.llmLatestContent as string;

    // The staged-refs join, computed against the tools the model can
    // CURRENTLY call (the slot's per-iteration surface when it has run, the
    // static catalog before it) — a spender the model cannot reach must not
    // be named as the way out.
    // With the tools off there is no spender to name: nothing can be called.
    const match =
      stagedRefs === undefined || withholdTools
        ? undefined
        : findStagedRefs(
            (scope.history as readonly LLMMessage[] | undefined) ?? [],
            stagedRefs.toolWants,
            new Set(
              (
                (scope.dynamicToolSchemas as readonly LLMToolSchema[] | undefined)?.map(
                  (t) => t.name,
                ) ?? stagedRefs.staticToolNames()
              ).values(),
            ),
            scope.placedTickets,
          );
    scope.evidenceRecovery = buildEvidenceRecovery(
      {
        iteration,
        originalRequest: scope.userMessage as string,
        rejectedDraft: flaggedAnswer,
        unsupported: values,
        ...(timeClaim?.status === 'overclaim' && { timeLimit: timeClaim.line }),
        ...(withholdTools && { toolsOff: true as const }),
      },
      gate.recoveryInstruction,
      match,
      pending.conclusion,
      pending.scriptClause,
    );
    scope.evidenceRecoveryUsed = false;
    const newHistory: LLMMessage[] = [...(scope.history as readonly LLMMessage[])];

    // The one-per-turn latch, spent BEFORE the loop turns: a second flagged
    // answer is recorded and (under `rails`) refused, never re-asked.
    scope.evidenceRevisionSpent = true;
    if (scope.findingsLayout !== undefined) {
      scope.findingsDisputes = rememberDisputes(
        scope.findingsLedger ?? [],
        pending,
        scope.findingsDisputes,
        newHistory,
      );
    }
    // Under an enforcing answer validation, the tools come off for the rest
    // of the run: read by request assembly, Route and the inputs layer.
    if (withholdTools) scope.toolsOffAfterRevision = true;

    // The event fires HERE, where the work is — the `steps_unfinished
    // { action: 'nudged' }` precedent. The decider files every other outcome
    // itself, so exactly one `evidence_checked` exists per judgement.
    typedEmit(scope, 'agentfootprint.agent.evidence_checked', {
      iteration,
      posture: gate.posture,
      candidates: pending.candidates,
      lookedUp: pending.lookedUp,
      unsupported: values.slice(0, MAX_REPORTED_VALUES),
      action: 'revision-asked',
      ...(timeClaim !== undefined && { timeClaim }),
      afterRevision: false,
      // What the correction TAUGHT, additively (absent when the join found
      // nothing): which staged refs and which spender tools it named.
      ...(match !== undefined && {
        stagedRefs: match.refs.map((r) => ({ ref: r.ref, kind: r.kind })),
        spenderTools: [...match.tools],
      }),
      // Under `code: 'match'`: the draft's fenced blocks, as the match read them.
      ...(pending.scripts !== undefined && { scripts: copyScriptsVerdict(pending.scripts) }),
    });

    // Close this iteration's bracket before the loop turns — every recorder
    // that synthesizes steps pairs `iteration_start`/`iteration_end` per
    // `iterIndex`, and the crash-checkpoint tracker snapshots history from
    // this payload (the SchemaRetry stage's reasoning, verbatim).
    typedEmit(scope, 'agentfootprint.agent.iteration_end', {
      turnIndex: 0,
      iterIndex: iteration,
      toolCallCount: 0,
      history: newHistory,
    });

    // A revision consumes an iteration, exactly as a tool call does — one more
    // real turn against the agent's declared budget.
    scope.iteration = iteration + 1;
  };
}
