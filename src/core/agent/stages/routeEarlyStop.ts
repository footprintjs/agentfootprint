/**
 * stages/routeEarlyStop — what the Route deciders do when a LIMIT cut a turn
 * short: the early-stop record (`recordEarlyStop`), the wrap-up test
 * (`wantsWrapUp`), the settle step every decider calls on `'final'` or
 * `'wrap-up'` (`settleWrapUp`) and the wrap-up's rationale. Moved out of
 * `route.ts` whole; behaviour unchanged.
 */

import type { TypedScope } from 'footprintjs';

import { typedEmit } from '../../../recorders/core/typedEmit.js';
import type { AgentState } from '../types.js';

/**
 * Record — and announce — a turn that a LIMIT cut short.
 *
 * Fires only when the model asked for tools and this decider refused to run
 * them. A turn that ended because the model was finished is not an early stop,
 * however many iterations it used.
 *
 * Three channels, deliberately, because before 8.14.0 there were none and the
 * caller received `''`:
 *
 *   1. `cost.limit_hit` — the reserved vocabulary (`kind: 'max_iterations'`
 *      has been in `CostLimitHitPayload` since it was written). **Only for the
 *      iteration limit.** A cost budget already emitted its own one-shot
 *      `limit_hit` from `emitCostTick`, at the moment it was crossed, carrying
 *      the real budget as `limit` — and since 8.14.0 carrying `action: 'abort'`
 *      when it is set to halt. A second event here would double-count the
 *      crossing AND report `limit` as the cumulative spend, which is not the
 *      limit;
 *   2. `scope.stoppedEarly` — committed, so the fact is provable after the run
 *      rather than only observable by whoever happened to be subscribed. Both
 *      reasons write it;
 *   3. a `console.warn`, once, and ONLY when the answer is empty — an empty
 *      string reaching a user is indistinguishable from a bug, and the library
 *      knows exactly why it is empty. Both reasons.
 *
 * It does NOT throw. Unlike 8.6.0's outstanding-consent case — a fault, where
 * the run hands back a plausible answer for work a tool never did — this is a
 * limit the consumer set doing precisely what it was set to do, and the answer
 * is sometimes a real one (a model can return content AND tool calls). Raising
 * would reject good answers to fix a bad one.
 */
function recordEarlyStop(
  scope: TypedScope<AgentState>,
  reason: 'max-iterations' | 'cost-budget',
  /** True when the WrapUp branch is about to run, so the answer the caller
   *  receives is not the one being measured here yet (9.56.0). */
  wrapUp: boolean,
): void {
  const toolCalls = scope.llmLatestToolCalls as readonly { name: string }[];
  const iteration = scope.iteration as number;
  const answerWasEmpty = ((scope.llmLatestContent as string | undefined) ?? '') === '';

  scope.stoppedEarly = {
    reason,
    iteration,
    pendingToolCalls: toolCalls.length,
    answerWasEmpty,
  };

  if (reason === 'max-iterations') {
    typedEmit(scope, 'agentfootprint.cost.limit_hit', {
      kind: 'max_iterations',
      limit: scope.maxIterations as number,
      actual: iteration,
      action: 'abort',
    });
  }

  // 9.56.0 — a FOURTH channel, and the one a dashboard reads. `limit_hit`
  // reports a limit being crossed and has to stay exactly that (it is the
  // reserved cost vocabulary, and a cost budget fires its own). This one
  // reports what the run DID about the crossing, which is the difference
  // between an outcome chip that says "answered" and one that says "answered
  // after the budget ran out". Emitted for BOTH limits: the fact is true
  // either way, and only `action` differs.
  typedEmit(scope, 'agentfootprint.agent.budget_exhausted', {
    reason,
    iteration,
    // `limit` only where the run actually HOLDS the limit. For a cost budget it
    // holds the cumulative spend instead, and reporting spend as a limit is the
    // exact mistake the `cost.limit_hit` comment above exists to avoid.
    ...(reason === 'max-iterations' && { limit: scope.maxIterations as number }),
    pendingToolCalls: toolCalls.length,
    action: wrapUp ? 'wrapped-up' : 'cut-short',
  });

  // Held back when a wrap-up is about to run: the answer this warning is
  // about does not exist yet, and warning about a string that is being
  // replaced would be the library complaining about its own draft.
  // `settleWrapUp` warns on the pass after, if the wrap-up came back empty
  // too.
  if (answerWasEmpty && !wrapUp) {
    // eslint-disable-next-line no-console
    console.warn(
      `[agentfootprint] this turn stopped at iteration ${iteration} because ` +
        `${
          reason === 'max-iterations' ? 'maxIterations was reached' : 'costBudget was reached'
        }, ` +
        `while the model was still asking for ${toolCalls.length} tool call(s). Those calls did ` +
        `not run, so the answer handed back is the empty string — not a refusal, and not the ` +
        `model's conclusion. Raise the limit, or read agent.stoppedEarly() and decide what to ` +
        `show.`,
    );
  }
}

/**
 * Is this would-be-final turn going to be WRAPPED UP instead (9.56.0)?
 *
 * Pure, so the four deciders can announce the branch they are really taking
 * before anything is recorded — the ordering every one of them already has
 * (`route_decided`, then the early-stop record).
 *
 * Only the ITERATION budget is wrapped up. A halting `costBudget` capped the
 * MONEY, and one more call would spend past the cap the person set; an action
 * cap says nothing about a call that takes no action. `wrapUpAsked` is the
 * one-per-turn latch: the wrap-up call itself can never buy a second one.
 */
export function wantsWrapUp(
  scope: TypedScope<AgentState>,
  earlyStop: 'max-iterations' | 'cost-budget' | undefined,
  hasWrapUp: boolean,
): boolean {
  return hasWrapUp && earlyStop === 'max-iterations' && scope.wrapUpAsked !== true;
}

/**
 * File what a limit did to this turn (9.56.0) — called at every moment the
 * four deciders answer `'final'` or `'wrap-up'`. Three outcomes:
 *
 *   • the wrap-up already ran → its answer IS the turn's answer: correct the
 *     committed record to describe that string (not the fragment it replaced),
 *     mark it `wrappedUp`, and warn only if even the wrap-up came back empty.
 *     Never a second `limit_hit`, never a second `budget_exhausted` — one
 *     crossing, one report;
 *   • a limit just fired → today's `recordEarlyStop`, told whether a wrap-up
 *     is about to run (which holds back the empty-answer warning, since the
 *     answer it is about does not exist yet);
 *   • neither → nothing, after one `undefined` check.
 */
export function settleWrapUp(
  scope: TypedScope<AgentState>,
  earlyStop: 'max-iterations' | 'cost-budget' | undefined,
  wrapUp: boolean,
): void {
  if (scope.wrapUpAsked === true) {
    const cut = scope.stoppedEarly;
    // Unreachable through the decider (the branch only runs after the record
    // is written), but a hand-built chart mounting the branch without the
    // decider must not take down a run — the SchemaRetry discipline.
    if (cut === undefined) return;
    const answer = (scope.llmLatestContent as string | undefined) ?? '';
    scope.stoppedEarly = { ...cut, answerWasEmpty: answer === '', wrappedUp: true };
    if (answer === '') {
      // eslint-disable-next-line no-console
      console.warn(
        `[agentfootprint] this turn stopped at iteration ${cut.iteration} because ` +
          `maxIterations was reached, while the model was still asking for ` +
          `${cut.pendingToolCalls} tool call(s). One more call went out with the tools ` +
          `withheld, asking for a final summary, and it came back EMPTY — so the answer ` +
          `handed back is still the empty string. Raise the limit, or read ` +
          `agent.stoppedEarly() and decide what to show.`,
      );
    }
    return;
  }
  if (earlyStop === undefined) return;
  recordEarlyStop(scope, earlyStop, wrapUp);
}

/** The `route_decided` rationale for a wrap-up. */
export function wrapUpRationale(scope: TypedScope<AgentState>): string {
  const pending = (scope.llmLatestToolCalls as readonly { name: string }[]).length;
  return (
    `maxIterations reached with ${pending} tool call(s) still pending — asking once more ` +
    `with the tools withheld, so the turn ends with a summary instead of a fragment`
  );
}
