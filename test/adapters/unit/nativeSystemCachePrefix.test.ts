import { describe, expect, it, vi } from 'vitest';
import { bedrock } from '../../../src/adapters/llm/BedrockProvider.js';
import { buildInput } from '../../../src/adapters/llm/BedrockProvider/request.js';
import { bedrockCacheFacts } from '../../../src/adapters/llm/bedrockModels.js';
import { buildMessagesBody } from '../../../src/adapters/llm/anthropicMessagesWire.js';
import { withSystemCachePrefix } from '../../../src/provider-contract/systemCachePrefix.js';
import type { LLMRequest } from '../../../src/provider-contract/types.js';

const model = 'us.anthropic.claude-opus-4-8';
const stable = 'Fixed instructions 📚';
const point = { cachePoint: { type: 'default', ttl: '1h' } };
const control = { type: 'ephemeral', ttl: '1h' };
function original(recall = 'First recall'): LLMRequest {
  return {
    model,
    systemPrompt: stable + '\n\n' + recall,
    messages: [{ role: 'user', content: 'hello' }],
    tools: [
      {
        name: 'lookup',
        description: 'Look up a value',
        inputSchema: { type: 'object', properties: {} },
      },
    ],
    cacheMarkers: [
      { field: 'tools', boundaryIndex: 0, ttl: 'long', reason: 'static tool' },
      { field: 'system', boundaryIndex: 0, ttl: 'long', reason: 'static instructions' },
      { field: 'messages', boundaryIndex: 0, ttl: 'short', reason: 'tail' },
    ],
  };
}
function enroll(request = original(), end: number | undefined = stable.length) {
  return withSystemCachePrefix(request, request.systemPrompt!, end);
}
function bedrockBody(req: LLMRequest) {
  return buildInput(req, req.model, 256, bedrockCacheFacts(req.model));
}
function anthropicBody(req: LLMRequest) {
  return buildMessagesBody(req, {
    model: req.model,
    provider: 'fixture',
    maxTokensDefault: 256,
    thinkingMode: () => 'none',
  });
}
function expectToolOnly(req: LLMRequest) {
  const bedrock = bedrockBody(req);
  expect(bedrock.input.system).toEqual([{ text: req.systemPrompt }]);
  expect(bedrock.cache.points).toBe(1);
  const anthropic = anthropicBody(req);
  expect(anthropic.system).toBe(req.systemPrompt);
  expect(anthropic.tools?.[0]).toHaveProperty('cache_control');
  expect(anthropic.messages[0].content).toBe('hello');
}

describe('native split system cache points', () => {
  it.each(['First recall', 'Second recall'])(
    'marks the fixed text and keeps %s after the point',
    (recall) => {
      const req = enroll(original(recall));
      expect(req.cacheMarkers?.map((m) => m.field)).toEqual(['tools']);
      const withSignal = { ...req, signal: new AbortController().signal };
      const bedrock = bedrockBody(withSignal);
      expect(bedrock.input.system).toEqual([{ text: stable }, point, { text: '\n\n' + recall }]);
      expect(bedrock.cache).toEqual({ reason: 'prepared', points: 2 });
      const anthropic = anthropicBody(withSignal);
      expect(anthropic.system).toEqual([
        { type: 'text', text: stable, cache_control: control },
        { type: 'text', text: '\n\n' + recall },
      ]);
      expect(anthropic.tools?.[0]).toHaveProperty('cache_control');
      expect(anthropic.messages[0].content).toBe('hello');
    },
  );

  it.each([undefined, 0, -1, 0.5, Infinity, stable.length - 1, original().systemPrompt!.length])(
    'leaves only the independent tool point for invalid offset %s',
    (end) => {
      const req = original();
      expectToolOnly(withSystemCachePrefix(req, req.systemPrompt!, end));
    },
  );

  it('requires the exact final system, selected model and issued list at native packing', () => {
    const req = enroll();
    expectToolOnly({ ...req, systemPrompt: req.systemPrompt + ' changed' });
    expectToolOnly({ ...req, model: 'global.anthropic.claude-opus-4-8' });
    expectToolOnly({ ...req, cacheMarkers: [...req.cacheMarkers!] });
    expectToolOnly(withSystemCachePrefix(original(), 'old composition', stable.length));
    expectToolOnly(withSystemCachePrefix(req, req.systemPrompt!, undefined));
  });

  it('keeps the original complete-prompt marker for ordinary requests', () => {
    const req = original();
    expect(bedrockBody(req).input.system).toEqual([{ text: req.systemPrompt }, point]);
    expect(anthropicBody(req).system).toEqual([
      { type: 'text', text: req.systemPrompt, cache_control: control },
    ]);
    expect(bedrockBody(req).cache.points).toBe(3);
  });

  it('an unrecognized model and a missing system offer cannot produce a split point', () => {
    const req = original();
    const unknown = enroll({ ...req, model: 'unsupported' });
    expect(bedrockBody(unknown)).toMatchObject({
      input: { system: [{ text: req.systemPrompt }] },
      cache: { points: 0, reason: 'route-unresolved' },
    });
    const withoutSystem = enroll({
      ...req,
      cacheMarkers: req.cacheMarkers?.filter((m) => m.field !== 'system'),
    });
    expectToolOnly(withoutSystem);
  });

  it('prepares the same split on actual Converse and ConverseStream inputs', async () => {
    class Converse {
      constructor(readonly input: unknown) {}
    }
    class ConverseStream extends Converse {}
    const send = vi.fn(async (command: Converse) =>
      command instanceof ConverseStream
        ? {
            stream: (async function* () {
              yield { messageStop: { stopReason: 'end_turn' } };
            })(),
          }
        : { output: { message: { content: [{ text: 'done' }] } }, stopReason: 'end_turn' },
    );
    const provider = bedrock({ _client: { send }, _commands: { Converse, ConverseStream } });
    const req = enroll();
    await provider.complete(req);
    for await (const _chunk of provider.stream!(req)) {
      /* consume transport */
    }
    expect(send.mock.calls).toHaveLength(2);
    for (const [command] of send.mock.calls)
      expect(command.input).toMatchObject({
        modelId: model,
        system: [{ text: stable }, point, { text: '\n\nFirst recall' }],
      });
  });
});
