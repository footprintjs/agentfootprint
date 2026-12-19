import type { PromptCaching } from '../../cache/types.js';
import type { LLMCallHooks } from '../../provider-contract/types.js';

// Automatic caching describes what the wire supports. It cannot establish
// which input buckets a compatible endpoint bills. This port does not expose
// the receipt's cached-token counts to the prompt-caching meter.
export const OPENAI_PROMPT_CACHING: PromptCaching = Object.freeze({
  mode: 'automatic',
  reportsUsage: false,
});

export type InputBilling = 'direct' | 'unknown';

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
  billing: InputBilling,
): void {
  if (usage === undefined) return;
  const cacheRead = usage.prompt_tokens_details?.cached_tokens;
  const input = usage.prompt_tokens;
  const splitKnown =
    billing === 'direct' &&
    Number.isSafeInteger(input) &&
    cacheRead !== undefined &&
    Number.isSafeInteger(cacheRead) &&
    cacheRead >= 0 &&
    cacheRead <= input;
  hooks?.onUsageReported?.({
    model,
    inputBasis: 'total',
    input,
    output: usage.completion_tokens,
    cacheRead,
    // Only the direct service's split establishes a zero write bucket.
    // Other endpoints can charge for writes even when reads are zero.
    ...(splitKnown && { cacheWrite: 0 }),
    thinking: usage.completion_tokens_details?.reasoning_tokens,
    final: true,
  });
}
