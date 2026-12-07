/**
 * answerReview/settle — for each fact the review shows, what would settle it.
 *
 * Pattern: Lookup table, one row per reason kind the pre-answer fold can
 *          find (`reads.ts` · `PRE_ANSWER_REASONS`); `settle.test.ts` holds
 *          the two equal. Read by the carrier (`carrier.ts` · `factLine`).
 * Role:    core/ layer, loaded only on an armed agent.
 * Emits:   N/A.
 *
 * ## Why a table
 *
 * Models often notice that information is missing yet cannot say WHICH
 * information would close the gap. The record can: each reason names what
 * was cut, unread, not covered or not held. So "what would settle it" is
 * library words keyed by the recorded reason — never the model's guess —
 * and the model only has to carry it into its answer.
 *
 * Each row NAMES the data, and never tells the model to act: whether the
 * model could fetch it itself (a reader tool, a call without side effects, a
 * rule that would allow it) is not known per kind, so the library does not
 * say so — a "you can do this now" would invite a repeated side-effecting
 * call or an attempt around a refusal.
 */

import type { PreAnswerReason } from './fold.js';

/** The kinds the review can show (`reads.ts` · `PRE_ANSWER_REASONS`). */
type ShownKind =
  | 'call-not-completed'
  | 'result-withheld'
  | 'result-cut'
  | 'placed-unread'
  | 'times-without-zone'
  | 'result-dropped-from-window'
  | 'work-not-finished'
  | 'coverage-gap'
  | 'declared-absent'
  | 'empty-undeclared'
  | 'period-not-held'
  | 'period-partly-held'
  | 'period-unknown'
  | 'period-undeclared'
  | 'period-differs-from-asked'
  | 'period-beyond-retention'
  | 'check-unreachable';

export const SETTLES: Readonly<Record<ShownKind, string>> = {
  'call-not-completed': 'the result of the call that did not complete',
  'result-withheld': 'the result a rule kept out',
  'result-cut': 'the part of the result that was cut off',
  'placed-unread': 'the content of the stored result',
  'times-without-zone': 'the time zone of those times',
  'result-dropped-from-window': 'the result that was dropped from the conversation window',
  'work-not-finished': 'the finished result of that work',
  'coverage-gap': 'data for what the tool did not check',
  'declared-absent': 'another source, if the answer may lie outside what was searched',
  'empty-undeclared': 'what the empty lookup searched',
  'period-not-held': 'data for the time the question asked about',
  'period-partly-held': 'data for the rest of that time',
  'period-unknown': 'what time the data covers',
  'period-undeclared': 'what time the result covers',
  'period-differs-from-asked': 'which part of what was read falls in the time asked about',
  'period-beyond-retention': 'an older source that still holds that time',
  'check-unreachable': 'the complete record of calls and result limits',
};

/** What would settle a fact, or `undefined` for a kind the review cannot show. */
export function settleOf(reason: PreAnswerReason['reason']): string | undefined {
  return (SETTLES as Readonly<Record<string, string>>)[reason];
}
