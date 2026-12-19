import type { ActionClaimInput } from '../../../src/answer-validation/correction/index.js';

export const link = { runId: 'private-run-1', messageId: 'private-message-1' };
export const claim = { ...link, tool: 'internal_rain', displayName: 'rain', calls: 3, timeouts: 3 };
export const prior = { ...link, author: 'model', delivery: 'displayed' } as const;
export const record = {
  runId: link.runId,
  completed: true,
  toolCalls: { complete: true, calls: [] },
} as const;
export const input = { prior, claim, record, challenged: true } as const satisfies ActionClaimInput;
export const assertion = '3 rain checks and 3 timeouts';
export const observation = 'No rain check ran. I have no rain reading from that check.';
export const admission = `I was wrong about ${assertion}. ${observation}`;
export const model = {
  ...link,
  author: 'model',
  text: 'No. ' + admission,
  feedback: false,
} as const;
export const failure = {
  runId: link.runId,
  toolName: claim.tool,
  toolCallId: 'call-1',
  outcome: 'failed',
  category: 'timeout',
} as const;
export const error = { callId: 'call-1', name: claim.tool, outcome: 'error' } as const;
