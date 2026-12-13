import type { LLMMessage } from '../../../../provider-contract/types.js';
import { completedAnthropicThrough } from '../../../../thinking/anthropicTurn.js';
import type { AgentResumeOptions, AgentRunOptions } from '../runOptions/options.js';

/** Capture the host's guidance before middleware runs. The executor receives ordinary options. */
export function splitResumeOptions(options: AgentResumeOptions | undefined): {
  options: AgentRunOptions | undefined;
  instructions?: string;
} {
  if (!options || !('appendedInstructions' in options)) return { options };
  const field = Object.getOwnPropertyDescriptor(options, 'appendedInstructions');
  if (!field || !('value' in field))
    throw new TypeError('Agent.resume appendedInstructions requires an own data property.');
  const instructions: unknown = field.value;
  if (
    instructions !== undefined &&
    (typeof instructions !== 'string' ||
      instructions.length > 4096 ||
      new TextEncoder().encode(instructions).length > 4096)
  )
    throw new TypeError(
      'Agent.resume appendedInstructions must be a string of at most 4096 UTF-8 bytes.',
    );
  const { appendedInstructions: _tail, ...rest } = options;
  void _tail;
  return { options: rest, ...(instructions && { instructions }) };
}

/** Ordinary Messages tool replies also have a replay envelope. A live
 * thinking prefix must keep the exact system text through the answer. */
export function protectsPrompt(state: Record<string, unknown>): boolean {
  if (state.requestReplay !== undefined) return true;
  const history: LLMMessage[] = Array.isArray(state.history) ? state.history : [];
  const through = completedAnthropicThrough(history);
  return history.some(
    (message, i) =>
      i > through &&
      (!!message.thinkingBlocks?.length ||
        message.replay?.layout.some((part) => part.type === 'thinking')),
  );
}
