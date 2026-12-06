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
import { committedRecordOf } from '../assessment/stage.js';
import type { AnswerAssessment } from '../assessment/types.js';
import type { AnswerFoldKey } from '../honesty/answerFoldReads.js';
import type { AgentState } from '../types.js';

export { preAnswerReads } from './reads.js';

/** One reason the pre-answer fold found, as the answer layer folds it. */
export type PreAnswerReason = AnswerAssessment['reasons'][number];

/**
 * The committed record the pre-answer fold reads: the answer layer's own
 * reader (`assessment/stage.ts` · `committedRecordOf`) over `reads`, with the
 * findings ledger cut to its `period` rows.
 */
export function preAnswerRecordOf(
  scope: TypedScope<AgentState>,
  reads: readonly AnswerFoldKey[],
): Record<string, unknown> {
  const record = committedRecordOf(scope, reads);
  const ledger = record.findingsLedger;
  if (Array.isArray(ledger)) {
    record.findingsLedger = ledger.filter(
      (row: unknown) =>
        typeof row === 'object' && row !== null && (row as { kind?: unknown }).kind === 'period',
    );
  }
  return record;
}

/** The pre-answer fold's reasons over a record from `preAnswerRecordOf`. */
export function preAnswerReasons(
  record: Readonly<Record<string, unknown>>,
): readonly PreAnswerReason[] {
  return assessLive({ sharedState: record }).reasons;
}
