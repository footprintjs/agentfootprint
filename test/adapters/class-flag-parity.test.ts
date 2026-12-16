/** Each adapter ships a function form and a class form. The class lists its
 * capability flags by hand, so a flag added to the function form can be missed
 * there, and the agent then treats the same provider differently by spelling. */
import { describe, expect, it } from 'vitest';
import type { LLMProvider } from '../../src/index.js';
import * as providers from '../../src/llm-providers.js';

class Command {}
const client = {
  _client: {},
  _commands: { Converse: Command, ConverseStream: Command },
  apiKey: 'fixture',
  model: 'fixture-model',
};
const pairs: readonly (readonly [string, () => LLMProvider, () => LLMProvider])[] = (
  [
    ['anthropic', 'AnthropicProvider'],
    ['bedrock', 'BedrockProvider'],
    ['openai', 'OpenAIProvider'],
    ['gemini', 'GeminiProvider'],
    ['ollama', 'OllamaProvider'],
    ['browserAnthropic', 'BrowserAnthropicProvider'],
    ['browserOpenai', 'BrowserOpenAIProvider'],
  ] as const
).flatMap(([fn, cls]) => {
  const make = (providers as Record<string, unknown>)[fn] as
    | ((options: unknown) => LLMProvider)
    | undefined;
  const Class = (providers as Record<string, unknown>)[cls] as
    | (new (options: unknown) => LLMProvider)
    | undefined;
  return make && Class ? [[fn, () => make(client), () => new Class(client)] as const] : [];
});

const flagsOf = (provider: LLMProvider) =>
  Object.fromEntries(
    Object.entries(provider).filter(
      ([key, value]) => key.startsWith('carries') && typeof value === 'boolean',
    ),
  );

describe('an adapter class carries every wire flag its function form declares', () => {
  it('covers the adapters', () => {
    expect(pairs.map(([name]) => name)).toEqual(
      expect.arrayContaining(['anthropic', 'bedrock', 'openai']),
    );
  });
  it.each(pairs)('%s', (_name, fromFunction, fromClass) => {
    expect(flagsOf(fromClass())).toMatchObject(flagsOf(fromFunction()));
  });
});
