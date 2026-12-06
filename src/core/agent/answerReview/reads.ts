/**
 * The pre-answer fold's read list, decided at build time.
 *
 * A leaf on purpose: the chart owner imports it for every agent, so it must not
 * pull in the assessment modules (`assessment/assess.ts`, `assessment/stage.ts`),
 * which load lazily, and only for an armed agent (the optional-family law,
 * `honesty/mounts.ts` · `loadAnswerStage`). The fold itself is `fold.ts`.
 */

import type { AnswerFoldKey } from '../honesty/answerFoldReads.js';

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
export function preAnswerReads(answerReads: readonly AnswerFoldKey[]): readonly AnswerFoldKey[] {
  return answerReads.filter((key) => PRE_ANSWER_KEYS.has(key));
}
