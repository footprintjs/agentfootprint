/**
 * The pre-answer fold's read list, decided at build time.
 *
 * A leaf on purpose: the chart owner imports it for every agent, so it must not
 * pull in the assessment modules (`assessment/assess.ts`, `assessment/stage.ts`),
 * which load lazily, and only for an armed agent (the optional-family law,
 * `honesty/mounts.ts` · `loadAnswerStage`). The fold itself is `fold.ts`.
 */

import type { AssessmentReason } from '../assessment/types.js';
import type { AnswerFoldKey } from '../honesty/answerFoldReads.js';

/** The answer layer's keys whose reasons exist before an answer does. */
export const PRE_ANSWER_KEYS: ReadonlySet<AnswerFoldKey> = new Set<AnswerFoldKey>([
  'history',
  'turnNumber',
  'findingsLedger',
  'coverageDeclared',
  'enteredToolCalls',
  'enteredToolCallsComplete',
  'settledToolCalls',
  'settledToolCallsComplete',
  'libraryResultLimits',
  'libraryResultLimitsIncomplete',
  'stoppedEarly',
  'argumentAsk',
]);

/**
 * The pre-answer read list, from the answer layer's: only the keys this
 * agent's arms can write (honesty law 9 — no phantom reads), in that order.
 */
export function preAnswerReads(answerReads: readonly AnswerFoldKey[]): readonly AnswerFoldKey[] {
  return answerReads.filter((key) => PRE_ANSWER_KEYS.has(key));
}

/**
 * The reason kinds the pre-answer fold can find — the only names
 * `.answerReview({ reasons })` accepts. A kind is here when its row in the
 * reason table (`assessment/reasons.ts` · `REASONS`) reads a key above, is not
 * an `answer` reason, and — from the findings ledger — comes from a `period`
 * row (`fold.ts` · `preAnswerRecordOf` keeps only those). `stopped-early` is
 * out: the review skips a stopped turn before it folds. A test derives this
 * list from the table, so the two cannot drift.
 */
export const PRE_ANSWER_REASONS: ReadonlySet<AssessmentReason> = new Set<AssessmentReason>([
  'argument-asked',
  'call-not-completed',
  'result-cut',
  'placed-unread',
  'times-without-zone',
  'result-dropped-from-window',
  'work-not-finished',
  'coverage-gap',
  'declared-absent',
  'empty-undeclared',
  'period-not-held',
  'period-partly-held',
  'period-unknown',
  'period-undeclared',
  'period-differs-from-asked',
  'period-beyond-retention',
]);
