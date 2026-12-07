/**
 * answerReview/settle — for each fact the review shows, what would settle it.
 *
 * Pattern: Lookup table, one row per reason kind the pre-answer fold can
 *          find (`reads.ts` · `PRE_ANSWER_REASONS`); the compiler holds it
 *          exhaustive. Read by the carrier (`carrier.ts` · `factLine`).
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
 * `you` rows are things the model can still do with its tools in this turn;
 * the rest name data only the person or the app can supply.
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

/** What would settle one fact, and who can supply it. */
export interface Settle {
  readonly by: 'you' | 'person-or-app';
  readonly what: string;
}

export const SETTLES: Readonly<Record<ShownKind, Settle>> = {
  'call-not-completed': { by: 'you', what: 'a completed call, if you can make one' },
  'result-withheld': { by: 'person-or-app', what: 'the result a rule kept out' },
  'result-cut': { by: 'person-or-app', what: 'the part of the result that was cut off' },
  'placed-unread': { by: 'you', what: 'reading the stored result with the tools you have' },
  'times-without-zone': { by: 'person-or-app', what: 'the time zone of those times' },
  'result-dropped-from-window': {
    by: 'you',
    what: 'the result again, read before you answer',
  },
  'work-not-finished': {
    by: 'you',
    what: 'the finished result, if the tool can give it in this turn',
  },
  'coverage-gap': { by: 'person-or-app', what: 'data for what the tool did not check' },
  'declared-absent': {
    by: 'person-or-app',
    what: 'another source, if the answer may lie outside what was searched',
  },
  'empty-undeclared': { by: 'person-or-app', what: 'what the empty lookup searched' },
  'period-not-held': { by: 'person-or-app', what: 'data for the time the question asked about' },
  'period-partly-held': { by: 'person-or-app', what: 'data for the rest of that time' },
  'period-unknown': { by: 'person-or-app', what: 'what time the data covers' },
  'period-undeclared': { by: 'person-or-app', what: 'what time the result covers' },
  'period-differs-from-asked': { by: 'you', what: 'a read of the time that was asked about' },
  'period-beyond-retention': {
    by: 'person-or-app',
    what: 'an older source that still holds that time',
  },
  'check-unreachable': {
    by: 'person-or-app',
    what: 'the complete record of calls and result limits',
  },
};

/** What would settle a fact, or `undefined` for a kind the review cannot show. */
export function settleOf(reason: PreAnswerReason['reason']): Settle | undefined {
  return (SETTLES as Readonly<Record<string, Settle>>)[reason];
}
