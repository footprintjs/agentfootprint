/**
 * signInStillOpen — a sign-in question that was answered too early is asked again.
 *
 * THE RULE: a sign-in question is over only when its call can go ahead, or when the person says no. Resumed before
 * that, nothing runs: no tool, no model call, and in a flow no next step. The same saved question stays open.
 *
 * A step that resumes cannot pause a second time, so this takes two halves:
 *
 *  1. The step throws the error of {@link leaveSignInOpen} (`toolCalls/execution/resumedCredential.ts`), which refuses
 *     the answer (`toolCalls/resume/openQuestion.ts`). That ends the leg wherever the agent is mounted, before the
 *     saved pause is used.
 *  2. The runner whose `resume()` was called turns that one error into the question again ({@link followResume}, from
 *     `runnerExecution.ts` for every runner): the checkpoint it was given, with the provider's new link.
 *
 * An app that resumes a chart with an executor of its own has no such runner. Its `resume()` rejects with the error,
 * and the pause it holds can be resumed again.
 *
 * THE LINK: whoever holds the authorization URL can finish the sign-in (`identity/consent.ts`), and an error that is
 * thrown inside a chart reaches the console and every recorder. So the error never carries it.
 * The question is kept here, for as long as that resume is in flight, and is read only where it goes back to the
 * caller.
 */
import type { ExecutorResult, FlowchartCheckpoint, PausedResult } from 'footprintjs';
import { CONSENT_PAUSE_KEY, consentQuestion, type ConsentRequest } from '../identity/consent.js';

/** The question as the caller gets it: what a sign-in pause carries as its `pauseData`. */
export interface SignInQuestion {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly question: string;
  readonly [CONSENT_PAUSE_KEY]: ConsentRequest;
}

/** A resume in flight. `left` is set when it ends because its sign-in is not done yet. */
interface ResumedLeg {
  left?: {
    readonly error: Error;
    readonly question: SignInQuestion;
    readonly signal: AbortSignal | undefined;
    /** Whether the question goes back to the caller, once {@link goesBack} has decided it. */
    asks?: boolean;
  };
}

/** The resumes in flight, by run id. A flow and all its members have one. An entry goes when its resume settles. */
const legs = new Map<string, ResumedLeg>();

/** The outcomes made here. The engine did not pause: the question is asked again. */
const outcomes = new WeakSet<object>();

/** What the person is asked, the first time and every time after. */
export function signInQuestion(
  call: { readonly toolCallId: string; readonly toolName: string },
  consent: ConsentRequest,
): SignInQuestion {
  return {
    toolCallId: call.toolCallId,
    toolName: call.toolName,
    question: consentQuestion(consent.service, call.toolName),
    [CONSENT_PAUSE_KEY]: consent,
  };
}

/**
 * The run `runId` ends with this question still open: note it for the runner that resumed it, and make the error
 * that ends the run. The error has no link.
 */
export function leaveSignInOpen(
  runId: string,
  question: SignInQuestion,
  signal: AbortSignal | undefined,
): Error {
  const error = Object.assign(
    new Error(
      `[resume] the sign-in for '${question[CONSENT_PAUSE_KEY].service}' is not done yet, so ` +
        `'${question.toolName}' did not run, and nothing else did. The saved pause is still open: resume it again ` +
        `when the person has signed in, or with { approved: false } when they will not.`,
    ),
    { code: 'ERR_SIGN_IN_STILL_OPEN' as const },
  );
  error.name = 'SignInStillOpenError';
  const leg = legs.get(runId);
  if (leg !== undefined) leg.left = { error, question, signal };
  return error;
}

/** Whether the run `runId` ends with its sign-in question asked again. That is no failure to report. */
export function leavesSignInOpen(runId: string): boolean {
  return goesBack(legs.get(runId));
}

/**
 * Whether this resume asks its question again. Not when the caller left, or the time was up, in that very moment: then
 * it is a failed run. Decided once, so what is reported and what `resume()` does always agree.
 */
function goesBack(leg: ResumedLeg | undefined): boolean {
  if (leg?.left === undefined) return false;
  return (leg.left.asks ??= leg.left.signal?.aborted !== true);
}

/**
 * Follow one resume from `checkpoint`, from the moment the engine names its run until it settles. When it came too
 * early, the runner goes on with the pause it was given, asked again with the provider's new link. To the engine
 * that run failed. Its lease rejects with the same error when the runner is done, so the runner asks
 * {@link ResumeFollower.cameTooEarly} there.
 */
export function followResume(checkpoint: FlowchartCheckpoint): ResumeFollower {
  const leg: ResumedLeg = {};
  let named: string | undefined;
  const end = (): void => {
    if (named !== undefined) legs.delete(named);
  };
  const cameTooEarly = (error: unknown): boolean => leg.left?.error === error;
  return {
    begin(runId) {
      named = runId;
      legs.set(runId, leg);
    },
    result: (execution) =>
      execution.then(
        (result) => {
          end();
          return result;
        },
        (error: unknown) => {
          end();
          if (leg.left === undefined || !cameTooEarly(error) || !goesBack(leg)) throw error;
          return askedAgain(checkpoint, leg.left.question);
        },
      ),
    cameTooEarly,
  };
}

/** What {@link followResume} hands the runner that resumes. */
export interface ResumeFollower {
  /** The engine named the run. */
  begin(runId: string): void;
  /** What the runner goes on with. Every result and every other error passes through. */
  result(execution: Promise<ExecutorResult>): Promise<ExecutorResult>;
  /** Whether `error` is the refusal that {@link result} turned into the question. */
  cameTooEarly(error: unknown): boolean;
}

function askedAgain(checkpoint: FlowchartCheckpoint, question: SignInQuestion): PausedResult {
  const copy = structuredClone(checkpoint);
  const pauseData = { ...(copy.pauseData as object | undefined), ...question };
  const outcome: PausedResult = { paused: true, checkpoint: { ...copy, pauseData } };
  outcomes.add(outcome);
  return outcome;
}

/** Whether `result` is a question that {@link followResume} asked again. */
export function isAskedAgain(result: unknown): boolean {
  return typeof result === 'object' && result !== null && outcomes.has(result);
}

/**
 * Whether two checkpoints are of ONE pause: the same question, before and after it was asked again. A pause names the
 * execution that asked it. Every leg has a run id of its own, so a question that a later leg asked is another one.
 */
export function isSamePause(one: FlowchartCheckpoint, other: FlowchartCheckpoint): boolean {
  const [asked, answered] = [one.pausedExecution, other.pausedExecution];
  return (
    asked !== undefined &&
    asked.runId === answered?.runId &&
    asked.runtimeStageId === answered.runtimeStageId
  );
}
