/**
 * answerReview/fold — the pre-answer fold: the part of the answer's standing
 * that does not depend on the answer.
 *
 * Pattern: Fold over the Trace. It reads COMMITTED keys only — the subset of
 *          the answer layer's read list (`honesty/answerFoldReads.ts`) whose
 *          reasons exist before an answer does — and runs the answer layer's
 *          own fold (`assessment/assess.ts` · `assessLive`) over them. No
 *          second rule: the reasons, their order and their sources are the
 *          answer layer's.
 * Role:    core/ layer, called by the Route decider before it files anything
 *          about a draft (`answerReview/judge.ts`).
 * Emits:   N/A.
 *
 * ## What it reads
 *
 * Declared coverage and absence, and emptiness (`coverageDeclared`,
 * `history`); library result limits (`libraryResultLimits`); entered and
 * settled calls; `stoppedEarly`; `argumentAsk`; and, from the findings
 * ledger, the results layer's `period` rows only. It is NOT the answer
 * layer's standing, which also reads the answer's citations, execution
 * claims, consultations and witness rows — those exist only after filing.
 */

import type { TypedScope } from 'footprintjs';

import { assessLive } from '../assessment/assess.js';
import type { AnswerAssessment } from '../assessment/types.js';
import type { AnswerFoldKey } from '../honesty/answerFoldReads.js';
import type { AgentState } from '../types.js';

/** The answer layer's keys whose reasons exist before an answer does. */
const PRE_ANSWER_KEYS: ReadonlySet<AnswerFoldKey> = new Set<AnswerFoldKey>([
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
export function preAnswerReads(answerReads: readonly string[]): readonly string[] {
  return answerReads.filter((key) => PRE_ANSWER_KEYS.has(key as AnswerFoldKey));
}

/** One reason the pre-answer fold found, as the answer layer folds it. */
export type PreAnswerReason = AnswerAssessment['reasons'][number];

/**
 * The committed record the pre-answer fold reads: each key in `reads` that
 * holds a value, as the committed object (`$getValue`); the findings ledger
 * cut to its `period` rows.
 */
export function preAnswerRecordOf(
  scope: TypedScope<AgentState>,
  reads: readonly string[],
): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const key of reads) {
    const value = scope.$getValue(key);
    if (value === undefined) continue;
    record[key] =
      key === 'findingsLedger' && Array.isArray(value)
        ? value.filter(
            (row: unknown) =>
              typeof row === 'object' &&
              row !== null &&
              (row as { kind?: unknown }).kind === 'period',
          )
        : value;
  }
  return record;
}

/** The pre-answer fold's reasons over a record from `preAnswerRecordOf`. */
export function preAnswerReasons(
  record: Readonly<Record<string, unknown>>,
): readonly PreAnswerReason[] {
  return assessLive({ sharedState: record }).reasons;
}
