import type { LLMCallHooks } from '../../provider-contract/types.js';

export interface OpenAIUsage {
  prompt_tokens: number;
  completion_tokens: number;
  prompt_tokens_details?: { cached_tokens?: number };
  completion_tokens_details?: { reasoning_tokens?: number };
}

export function openAIUsageReport(
  hooks: LLMCallHooks | undefined,
  usage: OpenAIUsage | undefined,
  model: string,
): void {
  if (usage === undefined) return;
  hooks?.onUsageReported?.({
    model,
    inputBasis: 'total',
    input: usage.prompt_tokens,
    output: usage.completion_tokens,
    cacheRead: usage.prompt_tokens_details?.cached_tokens,
    thinking: usage.completion_tokens_details?.reasoning_tokens,
    final: true,
  });
}
