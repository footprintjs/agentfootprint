/**
 * openQuestion — an error before the answer is taken leaves the question open.
 *
 * WHY a throw alone cannot say so: since FootPrintJS 17 an error after an answer is a failed step, like any
 * other. Inside a `Parallel` whose merge accepts failed branches it closes the question, and the run goes on
 * without the approval that nobody gave for this call. That is right for a tool that failed. It is wrong for an
 * answer that was for another request, or for a tool catalog that could not be loaded. So until the answer is
 * taken (`AnswerConsumption`) the error refuses it: `resume()` rejects with that error, wherever the agent is
 * mounted, and the same checkpoint can be answered again. Engines before 17 do so for every error.
 *
 * A chart behind a tool (`nestedApproval`) needs no such care: it asks only in an agent that runs by itself,
 * where every error rejects `resume()`.
 */
import { refuseAnswer } from '../../../../../lib/refuseAnswer.js';
import type { AnswerConsumption } from '../../../../answerConsumption.js';

/** A pause travels as a throw, too. It asks the next question, and is no failure. */
function isQuestion(error: unknown): boolean {
  const name = (error as { name?: unknown } | null | undefined)?.name;
  return name === 'PauseSignal' || name === 'InterruptSignal';
}

/**
 * Throw `error` on, out of a step that was given an answer. Until `answer` is taken, it refuses the answer.
 *
 * @param scope - The scope of the step that was given the answer.
 * @param answer - Whether this leg's answer was taken; absent in a handler built without resources.
 */
export function throwFromAnsweredStep(
  scope: object,
  answer: AnswerConsumption | undefined,
  error: unknown,
): never {
  if (refuseAnswer !== undefined && answer?.consumed === false && !isQuestion(error))
    refuseAnswer(scope, error as Error);
  throw error;
}
