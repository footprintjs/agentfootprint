/**
 * answerOnce — a pause that asks for no decision, used once.
 *
 * Two of the library's own questions run a call as soon as they are answered, without a decision: a missing detail
 * (`arguments/ask.ts`) and a sign-in (`execution/credentialAdmission.ts`). An app may hold a saved copy of such a
 * pause and resume it again: a second click, a retry, another server. Without a record the call ran again, and a
 * payment could go out twice. So the pause carries an id (`consentRequest.ts` · `mintAnswerRecord`), and the resume
 * that uses it spends the id where the answered consent requests are spent, before the call. A second resume is
 * refused, `'already-answered'`.
 *
 * A resume that comes before the sign-in is done runs nothing, so the pause stays open: the person signs in and
 * resumes it again. But the run went on, and the model may call another tool or this one again. Resuming the pause
 * after that would start the same part of the run twice, so the next batch uses it up before its first call
 * ({@link useOpenSignIn}).
 */
import type { TypedScope } from 'footprintjs';
import type { AnswerConsumption } from '../../../../answerConsumption.js';
import {
  noteDecisionTakenUp,
  recordedRequestId,
  spendDecision,
  type DecisionLedger,
} from '../../../../consentRequest.js';
import { ResumeDecisionError, type ResumeRefusalGate } from '../../../../pause.js';
import type { AgentState } from '../../../types.js';

/**
 * This library has the answer: from here every use of the pause passes through {@link useAnswerOnce}, or for a
 * consent gate through `spendDecision`. So a host that watches it can tell a resume that failed before using it
 * (`consentRequest.ts` · `watchDecisionUse`).
 */
export function noteAnswerTakenUp(scope: TypedScope<AgentState>): void {
  noteDecisionTakenUp(recordedRequestId(scope.$getValue('pausedRequest')));
}

/**
 * Use the pause up, before its call runs. Call it again and nothing happens: the first use cleared the record.
 * A pause saved before this record existed has none: its answer is taken as before, and nothing can count it. A
 * record that is there and cannot be read is no older pause: nobody can tell whether it was used, so it is refused.
 *
 * @throws ResumeDecisionError `'already-answered'` when an earlier resume used it, `'request-not-recorded'` when its
 * record cannot be read.
 */
export async function useAnswerOnce(
  scope: TypedScope<AgentState>,
  ledger: DecisionLedger,
  gate: Extract<ResumeRefusalGate, 'input' | 'credential'>,
  answer: AnswerConsumption | undefined,
): Promise<void> {
  const recorded = scope.$getValue('pausedRequest');
  const requestId = recordedRequestId(recorded);
  if (requestId === undefined) {
    if (recorded !== undefined) throw new ResumeDecisionError('request-not-recorded', gate);
    answer?.record();
    return;
  }
  const { signal } = scope.$getEnv();
  await spendDecision(ledger, { requestId, approved: true }, gate, signal, answer);
  scope.pausedRequest = undefined;
}

/**
 * Before a batch: use up the sign-in pause this leg resumed too early, if it is still open. Only a leg that took an
 * answer can have one, so any other batch reads nothing here and waits for nothing (`undefined`).
 */
export function useOpenSignIn(
  scope: TypedScope<AgentState>,
  ledger: DecisionLedger,
  answer: AnswerConsumption | undefined,
): Promise<void> | undefined {
  return answer?.consumed === false
    ? undefined
    : useAnswerOnce(scope, ledger, 'credential', undefined);
}
