import { readNestedToolWait } from '../../core/nestedToolApproval.js';
import { lazyRequire } from '../../lib/lazyRequire.js';
import { ownData } from '../../lib/boundedJson.js';
import type { PausedRun } from '../types.js';
import type { ApprovalBinding, ApprovalDecision } from './types.js';

export class DurableApprovalError extends Error {
  readonly code = 'ERR_RESUME_DECISION';
  constructor(message = 'The durable approval is unavailable.') {
    super(message);
    this.name = 'DurableApprovalError';
  }
}

/** Read the private working record through the same decoder as native resume. */
export function approvalBinding(paused: PausedRun): ApprovalBinding | undefined {
  const record = paused.checkpoint.sharedState.pausedNestedTool;
  if (record === undefined) return;
  const wait = readNestedToolWait(record);
  return {
    requestId: wait.question.requestId,
    occurrence: wait.occurrence,
    childGate: wait.gate.id,
    revision: wait.gate.revision,
    checkpoint: lazyRequire<typeof import('node:crypto')>('node:crypto')
      .createHash('sha256')
      .update(JSON.stringify(paused.checkpoint))
      .digest('hex'),
  };
}

/** The initial durable policy accepts one addressed Boolean decision. */
export function approvalDecision(input: unknown, binding: ApprovalBinding): ApprovalDecision {
  const { requestId, answer } = ownData(input, ['requestId', 'answer']);
  const { approved } = ownData(answer, ['approved']);
  if (requestId !== binding.requestId || typeof approved !== 'boolean')
    throw new DurableApprovalError();
  return { requestId: binding.requestId, answer: { approved } };
}
