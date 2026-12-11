import type { LLMCallHooks } from '../../../provider-contract/types.js';

function countOf(value: unknown, key: string): number | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return typeof descriptor?.value === 'number' ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

export function bedrockUsageReporter(hooks: LLMCallHooks | undefined, model: string) {
  const observe = hooks?.onUsageReported;
  if (observe === undefined) return undefined;
  return (usage: unknown, final = true) => {
    observe({
      model,
      inputBasis: 'fresh',
      input: countOf(usage, 'inputTokens'),
      output: countOf(usage, 'outputTokens'),
      cacheRead: countOf(usage, 'cacheReadInputTokens'),
      cacheWrite: countOf(usage, 'cacheWriteInputTokens'),
      final,
    });
  };
}
