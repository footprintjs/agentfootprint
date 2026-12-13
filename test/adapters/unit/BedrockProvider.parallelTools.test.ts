import { describe, expect, it } from 'vitest';
import { bedrock } from '../../../src/adapters/llm/BedrockProvider.js';
import type { BedrockConverseCommand } from '../../../src/adapters/llm/BedrockProvider/types.js';
import type { LLMRequest } from '../../../src/provider-contract/types.js';

const model = 'us.anthropic.claude-opus-4-8';
const tool = { name: 'point', description: 'Show one item', inputSchema: { type: 'object' } };
const request: LLMRequest = {
  model,
  messages: [{ role: 'user', content: 'Compare the bars' }],
  tools: [tool],
  systemPrompt: 'stable',
  cacheMarkers: [{ field: 'system', boundaryIndex: 0, ttl: 'short', reason: 'fixture' }],
};

class Converse {
  constructor(readonly input: BedrockConverseCommand) {}
}
class ConverseStream extends Converse {}

function setup(stream: boolean, parallelToolCalls?: boolean) {
  const calls: BedrockConverseCommand[] = [];
  const llm = bedrock({
    defaultModel: model,
    ...(parallelToolCalls !== undefined && { parallelToolCalls }),
    _commands: { Converse, ConverseStream },
    _client: {
      async send(command) {
        if (!(command instanceof Converse)) throw new Error('Expected SDK command');
        calls.push(command.input);
        if (command instanceof ConverseStream)
          return {
            stream: (async function* () {
              yield { messageStop: { stopReason: 'end_turn' } };
            })(),
          };
        return { output: { message: { content: [{ text: 'done' }] } }, stopReason: 'end_turn' };
      },
    },
  });
  return {
    calls,
    async send(req: LLMRequest) {
      if (!stream) await llm.complete(req);
      else
        for await (const _ of llm.stream!(req)) {
          /* drain */
        }
      return calls.at(-1)!;
    },
  };
}

describe.each([false, true])('Bedrock single-tool request (stream: %s)', (stream) => {
  it.each([
    'bedrock',
    model,
    'global.anthropic.claude-opus-4-8',
    'anthropic.claude-sonnet-4-6',
    'arn:aws:bedrock:us-east-1:123456789012:inference-profile/' + model,
  ])('preserves the default and sends only the Claude extension for %s', async (id) => {
    const req = { ...request, model: id };
    const normal = await setup(stream).send(req);
    expect(await setup(stream, true).send(req)).toStrictEqual(normal);
    expect(normal).not.toHaveProperty('additionalModelRequestFields');
    expect(normal.toolConfig).not.toHaveProperty('toolChoice');
    const actual = await setup(stream, false).send(req);
    expect(actual).toStrictEqual({
      ...normal,
      toolConfig: { ...normal.toolConfig, toolChoice: { auto: {} } },
      additionalModelRequestFields: { tool_choice: { disable_parallel_tool_use: true } },
    });
  });

  it('overrides either default per request without changing the next one', async () => {
    const normal = setup(stream, true);
    const single = setup(stream, false);
    const named: LLMRequest = { ...request, toolChoice: { type: 'tool', name: 'point' } };
    for (const req of [request, named, { ...request, tools: [] }]) {
      const ordinary = await normal.send(req);
      const restricted = await single.send(req);
      expect(await normal.send({ ...req, parallelToolCalls: false })).toStrictEqual(restricted);
      expect(await single.send({ ...req, parallelToolCalls: true })).toStrictEqual(ordinary);
      expect(await normal.send(req)).toStrictEqual(ordinary);
      expect(await single.send(req)).toStrictEqual(restricted);
    }
  });

  it('keeps a named tool and sends no choice at all without tools', async () => {
    const single = setup(stream, false);
    const named: LLMRequest = { ...request, toolChoice: { type: 'tool', name: 'point' } };
    const normal = await setup(stream).send(named);
    expect(normal.toolConfig?.toolChoice).toEqual({ tool: { name: 'point' } });
    expect(await single.send(named)).toStrictEqual({
      ...normal,
      additionalModelRequestFields: { tool_choice: { disable_parallel_tool_use: true } },
    });
    for (const tools of [undefined, []]) {
      const empty = { ...request, tools };
      expect(await single.send(empty)).toStrictEqual(await setup(stream).send(empty));
    }
  });

  it.each([
    'amazon.nova-pro-v1:0',
    'unknown',
    'anthropic.claude-unknown',
    'arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/' + model,
  ])('rejects an unrecognized Claude route %s before sending', async (id) => {
    const single = setup(stream, false);
    await expect(single.send({ ...request, model: id })).rejects.toThrow('parallelToolCalls');
    expect(single.calls).toEqual([]);
  });
});
