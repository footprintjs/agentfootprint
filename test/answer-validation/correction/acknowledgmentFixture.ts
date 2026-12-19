import { expect } from 'vitest';
import {
  assessActionAcknowledgment,
  bindActionClaim,
  type ActionAcknowledgmentInput,
  type ActionClaimInput,
  type ActionCorrectionResponse,
} from '../../../src/answer-validation/correction/index.js';
import { input, failure, error, record, link } from './fixture.js';

export function attempts(count: number, known = true): ActionClaimInput {
  const calls = Array.from({ length: count }, (_, i) => ({ ...error, callId: String(i) }));
  return {
    ...input,
    record: {
      ...record,
      toolCalls: { complete: true, calls },
      failures: known ? calls.map((call) => ({ ...failure, toolCallId: call.callId })) : [],
    },
  };
}

export function correction(
  action: 'retract' | 'stand_by' | 'unsure' = 'retract',
  calls: number | null = 0,
  timeouts: number | null = 0,
) {
  return { claimId: 'subject', action, correctedFacts: { calls, timeouts } };
}

export function linked(
  answer: string,
  history: ActionClaimInput = input,
  declaration?: ActionCorrectionResponse['correction'],
  singleClaim = true,
): ActionAcknowledgmentInput {
  const feedback = false;
  const responseId = 'follow-up';
  const claimId = 'subject';
  const binding = bindActionClaim(history, claimId, responseId, feedback, { singleClaim })!;
  return {
    history,
    binding,
    receipt: {
      ...link,
      claimId,
      responseId,
      feedback,
      author: 'model',
      response: { answer, ...(declaration && { correction: declaration }) },
    },
  };
}

export function recorded(example: ActionAcknowledgmentInput) {
  const result = assessActionAcknowledgment(example, true);
  expect(result.state).toBe('recorded');
  if (result.state !== 'recorded') throw new Error('Expected a recorded acknowledgment.');
  return result;
}
