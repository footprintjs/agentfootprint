import { describe, expect, it, vi } from 'vitest';
import { bedrock } from '../../../src/adapters/llm/BedrockProvider.js';
import { bedrockCacheFacts } from '../../../src/adapters/llm/bedrockModels.js';
import type { LLMRequest } from '../../../src/provider-contract/types.js';

const foundation = 'anthropic.claude-sonnet-4-5-20250929-v1:0';
const profile = 'us.' + foundation;
const arn = 'arn:aws:bedrock:us-east-1:123456789012:inference-profile/' + profile;
const opaque = 'test-cache-profile-42';
const applicationArn =
  'arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/' + opaque;

const request = (model: string): LLMRequest => ({
  model,
  systemPrompt: 'cacheable system',
  messages: [{ role: 'user', content: 'user' }],
  cacheMarkers: [{ field: 'system', boundaryIndex: 0, ttl: 'short', reason: 'fixture' }],
});

function adapter(inferenceProfileModels?: Record<string, string>) {
  class Converse {
    constructor(readonly input: unknown) {}
  }
  class ConverseStream {
    constructor(readonly input: unknown) {}
  }
  const send = vi.fn(async (command: unknown) => {
    if (command instanceof ConverseStream)
      return {
        stream: (async function* () {
          yield { contentBlockDelta: { delta: { text: 'reply' } } };
          yield { messageStop: { stopReason: 'end_turn' } };
        })(),
      };
    return { output: { message: { content: [{ text: 'reply' }] } }, stopReason: 'end_turn' };
  });
  const provider = bedrock({
    _client: { send },
    _commands: { Converse, ConverseStream },
    ...(inferenceProfileModels && { inferenceProfileModels }),
  });
  return { provider, send };
}

describe('Bedrock profile cache identity', () => {
  it('keeps the submitted system profile ARN while using its verified cache facts in both transports', async () => {
    expect(bedrockCacheFacts(arn)).toBe(bedrockCacheFacts(profile));
    const { provider, send } = adapter();
    const caching = provider.promptCaching;
    if (typeof caching !== 'function') throw new Error('expected per-model caching facts');
    expect(caching(arn)).toEqual(caching(profile));
    await provider.complete(request(profile));
    await provider.complete(request(arn));
    for await (const _chunk of provider.stream!(request(arn))) {
      /* exercise the SDK stream */
    }
    const inputs = send.mock.calls.map(([command]) => (command as { input: object }).input);
    expect(inputs[0]).toMatchObject({
      modelId: profile,
      system: [{ text: 'cacheable system' }, { cachePoint: { type: 'default' } }],
    });
    expect(inputs[1]).toEqual({ ...inputs[0], modelId: arn });
    expect(inputs[2]).toEqual(inputs[1]);
  });

  it('uses an exact copied application-profile declaration and refuses undeclared spellings', async () => {
    const declaration = { [opaque]: foundation, [applicationArn]: profile };
    const { provider, send } = adapter(declaration);
    declaration[opaque] = 'unsupported';
    for (const model of [opaque, applicationArn, opaque + '-another'])
      await provider.complete(request(model));
    const inputs = send.mock.calls.map(([command]) => (command as { input: object }).input);
    expect(inputs[0]).toMatchObject({
      modelId: opaque,
      system: [{ text: 'cacheable system' }, { cachePoint: { type: 'default' } }],
    });
    expect(inputs[1]).toEqual({ ...inputs[0], modelId: applicationArn });
    expect(inputs[2]).toMatchObject({
      modelId: opaque + '-another',
      system: [{ text: 'cacheable system' }],
    });
  });
});

describe('Opus 4.8 Converse cache profiles', () => {
  const base = 'anthropic.claude-opus-4-8';
  const systemProfile = 'us.' + base;

  it.each([
    ['us', 'us-east-1'],
    ['eu', 'eu-central-1'],
    ['jp', 'ap-northeast-1'],
    ['au', 'ap-southeast-2'],
    ['global', 'us-west-2'],
  ])('uses the exact %s profile and ARN on both operations', async (prefix, region) => {
    const id = prefix + '.' + base;
    const { provider, send } = adapter();
    const facts = bedrockCacheFacts(base);
    expect(facts).toMatchObject({
      minimumTokens: 1024,
      maxBreakpoints: 4,
      tools: true,
      longTtl: true,
    });
    for (const model of [id, `arn:aws:bedrock:${region}:123456789012:inference-profile/${id}`]) {
      expect(bedrockCacheFacts(model)).toBe(facts);
      const req: LLMRequest = {
        ...request(model),
        cacheMarkers: [{ field: 'system', boundaryIndex: 0, ttl: 'long', reason: 'fixture' }],
      };
      await provider.complete(req);
      for await (const _chunk of provider.stream!(req)) {
        /* consume the response */
      }
      const [complete, stream] = send.mock.calls
        .slice(-2)
        .map(([command]) => (command as { input: object }).input);
      expect(complete).toMatchObject({
        modelId: model,
        system: [{ text: 'cacheable system' }, { cachePoint: { type: 'default', ttl: '1h' } }],
      });
      expect(stream).toEqual(complete);
    }
  });

  it('keeps declared routes exact and built-in facts authoritative', async () => {
    const { provider, send } = adapter({
      [opaque]: base,
      [applicationArn]: systemProfile,
      [systemProfile]: 'amazon.nova-lite-v1:0',
    });
    for (const model of [
      opaque,
      applicationArn,
      systemProfile,
      'ca.' + base,
      'us.' + base + '-other',
    ])
      await provider.complete(request(model));
    const inputs = send.mock.calls.map(([command]) => (command as { input: object }).input);
    for (const [i, model] of [opaque, applicationArn, systemProfile].entries())
      expect(inputs[i]).toMatchObject({
        modelId: model,
        system: [{ text: 'cacheable system' }, { cachePoint: { type: 'default' } }],
      });
    for (const input of inputs.slice(3))
      expect(input).toMatchObject({ system: [{ text: 'cacheable system' }] });
    if (typeof provider.promptCaching !== 'function')
      throw new Error('expected per-model caching facts');
    expect(provider.promptCaching(systemProfile)).toEqual(provider.promptCaching(base));
  });
});
