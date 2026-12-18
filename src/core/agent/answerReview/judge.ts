/**
 * answerReview/judge — the review's step in the Route decider: decide whether
 * a would-be-final draft is shown the record's facts, and record the decision.
 *
 * Pattern: Walker step over committed state. Runs after the evidence VERDICT
 *          and before anything about the draft is filed (`stages/route.ts` ·
 *          `buildJudgingDecider`). Writes `AgentState.answerReview` on every
 *          final answer of an armed agent, and — when it fires — the shared
 *          request-only carrier (`evidenceRecovery`, kind `'answer-review'`).
 * Role:    core/ layer, loaded only on an armed agent.
 * Emits:   N/A (the decider announces the branch; the branch stage closes the
 *          iteration).
 *
 * ## When it fires
 *
 * The draft is a final answer that no limit cut short and no rule withheld;
 * the evidence verdict did not ask for its own revision (the decider returns
 * before this step when it did); the review's own latch (`answerReviewSpent`)
 * is unspent; and the pre-answer fold (`fold.ts`) has at least one reason —
 * of a kind `reasons` selects, when the option is given. With no such reason,
 * nothing is shown and no call is made, by construction.
 */

import type { TypedScope } from 'footprintjs';

import type { FindingsLedger } from '../findings/types.js';
import type { AgentState } from '../types.js';
import { answerReviewCarrier, composeAnswerReview, readingsOf } from './carrier.js';
import { preAnswerReasons, preAnswerRecordOf } from './fold.js';
import { isAnswerReviewMode } from './options.js';
import type { AnswerReviewRecord, AnswerReviewSkip } from './types.js';
import type { AnswerFoldKey } from '../honesty/answerFoldReads.js';
import type { AssessmentReason } from '../assessment/types.js';

/** What the Route decider is handed for the review — build-time facts only. */
export interface AnswerReviewRouteArm {
  /** The pre-answer fold's read list (`fold.ts` · `preAnswerReads`). */
  readonly reads: readonly AnswerFoldKey[];
  /** `.answerReview({ reasons })`: the only reason kinds that count. Absent: every kind. */
  readonly reasons?: readonly AssessmentReason[];
}

/**
 * The review's verdict on one would-be-final draft. Returns `true` when it
 * fired: the carrier and the record are written, and the caller routes to
 * the `answer-review` branch. Otherwise the record says why, and the draft
 * stands.
 */
export function judgeAnswerReview(
  scope: TypedScope<AgentState>,
  arm: AnswerReviewRouteArm,
  earlyStop: 'max-iterations' | 'cost-budget' | undefined,
  denied: boolean,
  draft: string,
  correctionSpent = false,
): boolean {
  const recorded = scope.answerReviewMode;
  // Seed writes the mode on every run of an armed agent; a hand-built chart
  // that skipped seed reads as off — it never asks.
  const mode = isAnswerReviewMode(recorded) ? recorded : 'off';
  if (scope.answerReviewSpent === true) {
    // The draft after the review: the record of the re-ask stands (a replayed
    // request restored it from the checkpoint with the latch). Tested BEFORE
    // the mode, so a spent review is never recorded as one that did not run.
    if (scope.answerReview === undefined) {
      scope.answerReview = { mode, fired: true, shownFacts: 0, shownClaims: 0 };
    }
    return false;
  }
  const skip = (reason: AnswerReviewSkip): false => {
    scope.answerReview = { mode, fired: false, reason, shownFacts: 0, shownClaims: 0 };
    return false;
  };
  if (mode === 'off') return skip('off');
  if (denied) return skip('denied');
  if (earlyStop !== undefined || scope.wrapUpAsked === true) return skip('stopped-early');
  if (correctionSpent || noBudget(scope)) return skip('no-budget');

  const found = preAnswerReasons(preAnswerRecordOf(scope, arm.reads));
  if (found.length === 0) return skip('no-reasons');
  // `reasons`: only the selected kinds count, and only they are shown.
  const selected = arm.reasons;
  const facts =
    selected === undefined ? found : found.filter((fact) => selected.includes(fact.reason));
  if (facts.length === 0) return skip('not-selected');
  const readings =
    mode === 'facts-and-claims'
      ? readingsOf([...((scope.findingsLedger as FindingsLedger | undefined) ?? [])])
      : undefined;
  const composed = composeAnswerReview({
    draft,
    facts,
    ...(readings !== undefined && { readings }),
  });
  if (composed === undefined) return skip('too-large');

  scope.evidenceRecovery = answerReviewCarrier(composed.instruction, scope.iteration as number);
  const record: AnswerReviewRecord = {
    mode,
    fired: true,
    shownFacts: composed.shownFacts,
    shownClaims: composed.shownClaims,
  };
  scope.answerReview = record;
  return true;
}

/**
 * No budget is left for one more call, though the draft itself was a natural
 * final answer: the iteration budget is used up (`maxIterations`), or a
 * halting `costBudget` was hit.
 */
function noBudget(scope: TypedScope<AgentState>): boolean {
  if ((scope.iteration as number) >= (scope.maxIterations as number)) return true;
  return scope.costBudgetHit === true && scope.costBudgetOnExceed === 'halt';
}

/** The `route_decided` rationale for a review. */
export function answerReviewRationale(scope: TypedScope<AgentState>): string {
  const shown = scope.answerReview;
  return (
    `final answer rests on a record with ${shown?.shownFacts ?? 0} recorded fact(s) to show — ` +
    `showing them to the model for one review (at most once per turn)`
  );
}
