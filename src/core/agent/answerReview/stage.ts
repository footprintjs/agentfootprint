/**
 * answerReview/stage — the `answer-review` branch: the one re-ask the review
 * spends when the Route decider found facts to show.
 *
 * Pattern: Walker step, the SchemaRetry mechanism verbatim. Mounted as a
 *          branch of the Route decider on an agent built with
 *          `.answerReview()`, carrying `{ loopTo }` to the same target the
 *          `tool-calls` branch loops to: the review is one more ordinary turn
 *          of the ReAct loop, with its own `iteration_start` / `llm_start` /
 *          `llm_end` bracket and its own `cost.tick` against `costBudget`.
 *          The tools stay on — the model can call one to check a fact.
 * Role:    core/ layer. The decider already composed the carrier and wrote
 *          it to the shared request-only slot (`evidenceRecovery`, kind
 *          `'answer-review'`) with the turn's record (`answerReview`); this
 *          stage does the asking's bookkeeping.
 * Emits:   `agentfootprint.agent.iteration_end` — closing this iteration's
 *          bracket before the loop turns (no new event type).
 *
 * The draft is never edited and never pushed into `history`: it is quoted in
 * the carrier, which is served once, on the next request, as a system piece.
 */

import type { TypedScope } from 'footprintjs';

import type { LLMMessage } from '../../../provider-contract/types.js';
import { typedEmit } from '../../../recorders/core/typedEmit.js';
import type { AgentState } from '../types.js';

/** The `answer-review` branch's stage. */
export function answerReviewStage(scope: TypedScope<AgentState>): void {
  const pending = scope.evidenceRecovery;
  if (pending?.kind !== 'answer-review') {
    // Unreachable through the decider, which writes the carrier immediately
    // before routing here. Returning quietly keeps a hand-built chart that
    // mounts this branch without the decider from taking down a run (the
    // SchemaRetry discipline).
    return;
  }
  const iteration = scope.iteration as number;
  // Served once: the request-bearing call marks it used when it succeeds.
  scope.evidenceRecoveryUsed = false;
  // The one-per-turn latch, spent BEFORE the loop turns: the next draft is
  // never reviewed again this turn.
  scope.answerReviewSpent = true;

  // Close this iteration's bracket before the loop turns — every recorder
  // that synthesizes steps pairs `iteration_start`/`iteration_end` per
  // `iterIndex`, and the crash-checkpoint tracker snapshots history from
  // this payload (the evidence recheck's reasoning, verbatim).
  typedEmit(scope, 'agentfootprint.agent.iteration_end', {
    turnIndex: 0,
    iterIndex: iteration,
    toolCallCount: 0,
    history: [...(scope.history as readonly LLMMessage[])],
  });

  // A review consumes an iteration, exactly as a tool call does — one more
  // real turn against the agent's declared budget.
  scope.iteration = iteration + 1;
}
