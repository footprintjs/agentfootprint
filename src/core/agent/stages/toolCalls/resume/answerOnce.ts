/**
 * answerOnce — a pause that asks for no decision, used once.
 *
 * Two of the library's own questions run a call as soon as they are answered, without a decision: a missing detail
 * (`arguments/ask.ts`) and a sign-in (`execution/credentialAdmission.ts`). An app may hold a saved copy of such a
 * pause and resume it again: a second click, a retry, another server. Without a record the call ran again, and a
 * payment could go out twice. So the pause carries an id (`consentRequest.ts` · `mintAnswerRecord`), and the resume
 * that uses it spends the id where the answered consent requests are spent, before the call. A second resume is
 * refused, `'already-answered'`.
 */
import type { TypedScope } from 'footprintjs';
import type { AnswerConsumption } from '../../../../answerConsumption.js';
import {
  noteDecisionTakenUp,
  recordedRequestId,
  spendDecision,
  type DecisionLedger,
} from '../../../../consentRequest.js';
import type { ResumeRefusalGate } from '../../../../pause.js';
import type { AgentState } from '../../../types.js';

/**
 * This library has the answer: from here every use of the pause passes through {@link useAnswerOnce}, so a host that
 * watches it can tell a resume that failed before using it (`consentRequest.ts` · `watchDecisionUse`).
 */
export function noteAnswerTakenUp(scope: TypedScope<AgentState>): void {
  noteDecisionTakenUp(recordedRequestId(scope.$getValue('pausedRequest')));
}

/**
 * Use the pause up, before its call runs. Call it again and nothing happens: the first use cleared the record.
 * A pause saved before this record existed has none: its answer is taken as before, and nothing can count it.
 *
 * @throws ResumeDecisionError `'already-answered'` when an earlier resume used it.
 */
export async function useAnswerOnce(
  scope: TypedScope<AgentState>,
  ledger: DecisionLedger,
  gate: Extract<ResumeRefusalGate, 'input' | 'credential'>,
  answer: AnswerConsumption | undefined,
): Promise<void> {
  const requestId = recordedRequestId(scope.$getValue('pausedRequest'));
  if (requestId === undefined) {
    answer?.record();
    return;
  }
  const { signal } = scope.$getEnv();
  await spendDecision(ledger, { requestId, approved: true }, gate, signal, answer);
  scope.pausedRequest = undefined;
}
