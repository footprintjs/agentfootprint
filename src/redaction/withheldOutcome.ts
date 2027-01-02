import type { RunnerOutcomePayload } from '../events/types.js';
import { SERVED_PLACEHOLDER } from './placeholder.js';

export function isNoAnswer(value: unknown): value is NonNullable<RunnerOutcomePayload['noAnswer']> {
  return value === 'several-ends' || value === 'not-text';
}

/** A withheld answer is distinguishable from a missing one. Never reconstruct
 * identifiers, model names or the original prose from other parts of a file. */
export function withheldOutcome(
  status: RunnerOutcomePayload['status'],
  durationMs?: number,
  noAnswer?: RunnerOutcomePayload['noAnswer'],
): RunnerOutcomePayload {
  return {
    schemaVersion: 1,
    status,
    redacted: true,
    chart: { id: SERVED_PLACEHOLDER },
    ...(durationMs !== undefined && { durationMs }),
    question: SERVED_PLACEHOLDER,
    ...(status === 'completed' && (noAnswer ? { noAnswer } : { answer: SERVED_PLACEHOLDER })),
  };
}
