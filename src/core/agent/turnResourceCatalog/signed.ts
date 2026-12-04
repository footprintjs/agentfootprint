import { completedAnthropicThrough } from '../../../thinking/anthropicTurn.js';
import type { LLMMessage } from '../../../provider-contract/types.js';

/** Bedrock may start a new unsigned turn. It cannot re-encode an open signed prefix. */
export function needsSignedReplay(history: readonly LLMMessage[], frame: unknown): boolean {
  if (frame !== undefined) return true;
  const completed = completedAnthropicThrough(history);
  return history.some((message, index) => index > completed && message.replay !== undefined);
}
