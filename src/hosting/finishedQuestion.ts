/**
 * hosting/finishedQuestion — a plain question whose turn is over, although the resume with its answer failed.
 *
 * A plain question (`askHuman`) records no use, so after a failed resume a door keeps it, and the person can answer
 * again. That is wrong when a sign-in is missing (`core/agent/missingSignIn.ts`), in two cases:
 *
 *  - The resume ended with that error. The model read the answer and finished.
 *  - The saved question holds that fact already, and nobody can say why the resume failed: a flow of flows can lose
 *    the reason (`core-flow/README.md`, "Known gaps"). The missing sign-in is the likely one, and a question kept for
 *    it would stay for good, because every new answer ends the same way.
 *
 * Any other failure keeps the question, also when a sign-in was missing before it: a model that was down, a person who
 * left the page or a value the question does not take say nothing about the turn, and the same answer can still do.
 *
 * So the question is closed, and the next message continues the conversation as of the question
 * ({@link ANSWER_NOT_KEPT}). The person is told of the failure as for any other.
 */
import { firstMissingSignIn, signInErrorIn } from '../core/agent/missingSignIn.js';
import { lostAReason } from '../core-flow/childOutcome.js';
import { pausedCallIdOf, pausedStateOf } from '../core/consentPauseState.js';
import { isSamePause } from '../core/signInStillOpen.js';
import type { LLMMessage } from '../provider-contract/types.js';
import { readPausedRun, toEnvelope } from './envelope.js';
import { ASK_THE_PERSON, noticeFor, openToolCalls, settleOpenCalls } from './openCalls.js';
import type { PausedRun, SessionLifecycle } from './types.js';

/**
 * What the model reads for the question. Its answer went with the failed run, and so did whatever that run did after
 * it: a tool that needed no sign-in may have run, and this conversation does not show it. So the notice says so. A
 * model that only hears "ask again" may pay twice.
 */
export const ANSWER_NOT_KEPT =
  'The person answered that question, but the turn did not finish, and a sign-in was missing. The answer was not ' +
  'kept, and neither was anything the turn did after it: other tools may have run, and that is not recorded here. ' +
  `Before you repeat such a call: ${ASK_THE_PERSON} If the answer is still needed, ask the question again.`;

/**
 * Close the stored question when its turn is over: `error` is what its resume failed with. Only over that same
 * question, read back from the store: never over a newer pause, a conversation, or a store that cannot be read.
 */
export async function closeFinishedQuestion(input: {
  readonly store: SessionLifecycle;
  readonly sessionId: string;
  readonly paused: PausedRun;
  readonly error?: unknown;
  readonly settle?: () => Promise<void> | undefined;
}): Promise<'over' | 'kept'> {
  const { store, sessionId, paused } = input;
  if (signInErrorIn(input.error) === undefined && !likelyMissedASignIn(paused, input.error))
    return 'kept';
  try {
    await input.settle?.();
  } catch {
    // a write that would not drain does not keep the question open
  }
  try {
    const stored = await store.hydrate(sessionId);
    if (stored?.format !== 'flowchart-v1') return 'kept';
    if (!isSamePause(readPausedRun(stored).checkpoint, paused.checkpoint)) return 'kept';
    await store.persist(
      sessionId,
      toEnvelope({ ...paused.conversation, history: historyAfter(paused) }),
    );
    return 'over';
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(
      '[hosting] a question whose turn is over could not be closed in the session store; the session keeps ' +
        'refusing new messages until it is. Store error:',
      err instanceof Error ? err.name : typeof err,
    );
    return 'kept';
  }
}

/** The failure does not say why, and the saved question holds a sign-in that was missing before it. */
function likelyMissedASignIn({ checkpoint }: PausedRun, error: unknown): boolean {
  return lostAReason(error) && firstMissingSignIn(pausedStateOf(checkpoint) ?? {}) !== undefined;
}

/** The conversation as of the question, with the question and every other open call settled. */
function historyAfter({ conversation, checkpoint }: PausedRun): readonly LLMMessage[] {
  const asked = openToolCalls(conversation.history).find(
    ({ id }) => id === pausedCallIdOf(checkpoint),
  );
  return settleOpenCalls([
    ...conversation.history,
    ...(asked === undefined ? [] : [noticeFor(asked, ANSWER_NOT_KEPT, 'outcome-unknown')]),
  ]);
}
