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
  const cacheRead = usage.prompt_tokens_details?.cached_tokens;
  hooks?.onUsageReported?.({
    model,
    inputBasis: 'total',
    input: usage.prompt_tokens,
    output: usage.completion_tokens,
    cacheRead,
    // This API bills no cache-write bucket: a prompt is either cached input or
    // ordinary input, and `prompt_tokens` holds both. Say so only when the reply
    // itemized its cached share; without that the split of the input is unknown,
    // and a reader must not price all of it as fresh input.
    ...(cacheRead !== undefined && { cacheWrite: 0 }),
    thinking: usage.completion_tokens_details?.reasoning_tokens,
    final: true,
  });
}
