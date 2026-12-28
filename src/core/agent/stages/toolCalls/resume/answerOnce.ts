/**
 * answerOnce — a pause that asks for no approval, used once.
 *
 * Two of the library's own questions run a call without an approval: a missing detail as soon as it is answered
 * (`arguments/ask.ts`), and a sign-in as soon as it is done (`execution/credentialAdmission.ts`). An app may hold a
 * saved copy of such a pause and resume it again: a second click, a retry, another server. Without a record the call
 * ran again, and a payment could go out twice. So the pause carries an id (`core/answerRecord.ts`), and the resume that
 * uses it spends the id where the answered consent requests are spent, before the call. A second resume is refused,
 * `'already-answered'`.
 *
 * A sign-in pause that is resumed before the person has signed in is not used, and nothing goes on: the question is
 * asked again (`core/signInStillOpen.ts`). It is over when its call runs, or when the person says no. A "no" is final
 * as soon as it is read ({@link declineSignIn}), before anything else can fail or refuse the call: a later "I signed
 * in" must never run a call that a person refused. One more thing ends the call: a permission, or a tool that changed
 * meanwhile, refuses it. The run goes on then, and what it does next must happen once, too:
 *
 *  - An agent that runs by itself has nothing after it. Its pause stays open: the person signs in, and the app
 *    resumes it again. But when the model calls another tool first, the pause is used up before the first call of
 *    that batch ({@link useOpenSignIn}).
 *  - A member of a flow has the flow's next step after it, which can be a payment. So its pause is used up as soon
 *    as the run goes on ({@link goOnFromSignIn}). The sign-in is asked for again when the model calls the tool
 *    again, or in a new run.
 */
import type { TypedScope } from 'footprintjs';
import type { AnswerConsumption } from '../../../../answerConsumption.js';
import {
  noteDecisionTakenUp,
  recordedRequestId,
  spendDecision,
  type DecisionLedger,
} from '../../../../consentRequest.js';
import type { CheckInDecision } from '../../../../checkin.js';
import {
  ResumeDecisionError,
  type ConsentGateKind,
  type ResumeRefusalGate,
} from '../../../../pause.js';
import { refuseKnownSpent } from '../../../resumeAnswer.js';
import type { AgentState } from '../../../types.js';
import type { ToolCallsHandlerDeps } from '../contracts/handlerDeps.js';

type OnceOnlyGate = Extract<ResumeRefusalGate, 'input' | 'credential'>;

/**
 * This library has the answer: from here every use of the pause passes through {@link useAnswerOnce}, or for a
 * consent gate through `spendDecision`. So a host that watches it can tell a resume that failed before using it
 * (`consentRequest.ts` · `watchDecisionUse`).
 */
export function noteAnswerTakenUp(scope: TypedScope<AgentState>): void {
  noteDecisionTakenUp(recordedRequestId(scope.$getValue('pausedRequest')));
}

/**
 * The id of the pause's record. `undefined` when there is none: this leg used it up already, or the pause was saved
 * before this record existed. Such an older pause is answered as before, and nothing can count it. A record that is
 * there and cannot be read is no older pause: nobody can tell whether it was used, so it is refused.
 */
function recordIdOf(scope: TypedScope<AgentState>, gate: OnceOnlyGate): string | undefined {
  const recorded = scope.$getValue('pausedRequest');
  const requestId = recordedRequestId(recorded);
  if (requestId === undefined && recorded !== undefined)
    throw new ResumeDecisionError('request-not-recorded', gate);
  return requestId;
}

/** What a person said instead of signing in. The model reads the note. */
export interface SignInDeclined {
  readonly note?: string;
}

/**
 * Use the pause up, before its call runs. Call it again and nothing happens: the first use cleared the record.
 *
 * @param approved `false` when the person declined, so a host can tell that the call did not run.
 * @throws ResumeDecisionError `'already-answered'` when an earlier resume used it, `'request-not-recorded'` when its
 * record cannot be read.
 */
export async function useAnswerOnce(
  scope: TypedScope<AgentState>,
  ledger: DecisionLedger,
  gate: OnceOnlyGate,
  answer: AnswerConsumption | undefined,
  approved = true,
): Promise<void> {
  const requestId = recordIdOf(scope, gate);
  if (requestId === undefined) {
    answer?.record();
    return;
  }
  const { signal } = scope.$getEnv();
  await spendDecision(ledger, { requestId, approved }, gate, signal, answer);
  scope.pausedRequest = undefined;
}

/**
 * Before a sign-in pause goes on, and before its question is asked again: refuse one that this process knows was used,
 * or whose record cannot be read. So nobody is sent to sign in for a pause that no sign-in can continue. A ledger of
 * the app's own cannot say so for certain (`DecisionLedger.isSpent`): only its `spend` refuses, before the call.
 *
 * @throws ResumeDecisionError as {@link useAnswerOnce}.
 */
export function refuseUsedSignIn(scope: TypedScope<AgentState>, ledger: DecisionLedger): void {
  const requestId = recordIdOf(scope, 'credential');
  if (requestId !== undefined) refuseKnownSpent(ledger, requestId, 'credential');
}

/**
 * Read the answer to a sign-in as a "no": an object whose own `approved` is `false`, as `checkInDeclined()` makes it.
 * Anything else says "I signed in", which only the credential provider can confirm.
 *
 * @throws ResumeDecisionError `'other-request'` when the "no" names another question than this one. A click that was
 * meant for an earlier question must not close this one.
 */
export function readSignInDeclined(
  scope: TypedScope<AgentState>,
  input: unknown,
): SignInDeclined | undefined {
  if (typeof input !== 'object' || input === null) return undefined;
  const own = (key: string): unknown => Object.getOwnPropertyDescriptor(input, key)?.value;
  if (own('approved') !== false) return undefined;
  const named = own('requestId');
  if (named !== undefined && named !== recordIdOf(scope, 'credential'))
    throw new ResumeDecisionError('other-request', 'credential');
  const note = own('note');
  return typeof note === 'string' && note !== '' ? { note } : {};
}

/**
 * The person will not sign in: the pause is used up, so its call never runs. Nobody waits for that sign-in any more, so
 * the turn may end with an answer.
 *
 * Call it as soon as the "no" is read. What comes after it can fail, such as a tool catalog that cannot be loaded, and
 * a pause that is still open then would take another answer.
 */
export async function declineSignIn(
  scope: TypedScope<AgentState>,
  deps: Pick<ToolCallsHandlerDeps, 'signInIsOver'>,
  ledger: DecisionLedger,
  answer: AnswerConsumption | undefined,
): Promise<void> {
  await useAnswerOnce(scope, ledger, 'credential', answer, false);
  if (scope.pausedCredentialService !== undefined)
    deps.signInIsOver?.(scope, scope.pausedCredentialService);
}

/**
 * The last moment before the waiting call runs: use its sign-in pause up. When it cannot be used, `endWith` gets the
 * error first, and the resume ends with it. A throw alone would read there as a failed tool, and the run would go on.
 */
export async function useSignInBeforeCall(
  scope: TypedScope<AgentState>,
  ledger: DecisionLedger,
  answer: AnswerConsumption | undefined,
  endWith: (error: Error) => void,
): Promise<void> {
  try {
    await useAnswerOnce(scope, ledger, 'credential', answer);
  } catch (error) {
    endWith(error as Error);
    throw error;
  }
}

/**
 * The waiting call is over, and the run goes on. In a member of a flow the pause is used up here when the call did
 * not run: resumed again, the same saved pause would run the flow's next steps twice.
 *
 * @param ownRun Whether the agent runs by itself, and is no member of a flow.
 */
export async function goOnFromSignIn(
  scope: TypedScope<AgentState>,
  ledger: DecisionLedger,
  ownRun: boolean,
  answer: AnswerConsumption | undefined,
): Promise<void> {
  if (!ownRun) await useAnswerOnce(scope, ledger, 'credential', answer);
  answer?.record();
}

/**
 * The waiting call is refused before its door is reached, and the run goes on without it. The answer is used here
 * then, as every door does with its own: resumed again, the same saved pause would run a flow's next steps twice. A
 * plain pause takes no decision, so there is nothing to use.
 *
 * @param decision The approval or decline of a consent gate, already checked against the paused request.
 * @param ownRun As for {@link goOnFromSignIn}, which decides for a sign-in.
 * @throws ResumeDecisionError as {@link useAnswerOnce}.
 */
export async function useAnswerOfRefusedCall(
  scope: TypedScope<AgentState>,
  ledger: DecisionLedger,
  decision: { readonly gate: ConsentGateKind; readonly taken: CheckInDecision } | undefined,
  ownRun: boolean,
  answer: AnswerConsumption | undefined,
): Promise<void> {
  if (scope.pausedCredential === true) return goOnFromSignIn(scope, ledger, ownRun, answer);
  if (decision === undefined) return;
  await spendDecision(ledger, decision.taken, decision.gate, scope.$getEnv().signal, answer);
  scope.pausedRequest = undefined;
}

/**
 * Before a batch: use up the sign-in pause whose call was refused in this leg, if it is still open. Only a leg that took an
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
