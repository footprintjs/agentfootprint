import { flowChart, type TypedScope } from 'footprintjs';
import { describe, expect, it } from 'vitest';
import { Agent, defineTool } from '../../../src/index.js';
import { bedrock } from '../../../src/adapters/llm/BedrockProvider.js';
import type { RunConfig } from '../../../src/core/agent/types/configuration.js';

const profile = 'us.anthropic.claude-sonnet-4-6';
const short = { cachePoint: { type: 'default' } };
const long = { cachePoint: { type: 'default', ttl: '1h' } };
const base = { text: 'Base text.' };
const a = { text: '\n\nSegment A.' };
const b = { text: '\n\nSegment B.' };
const both = { afterMemory: 'reference', stablePrefixTtl: 'long' } as const;
type Body = {
  system: unknown[];
  toolConfig: { tools: unknown[] };
  messages: { content: unknown[] }[];
};
const memory = (id: string, text: string) => ({
  id,
  type: 'episodic' as const,
  timing: 'turn-start' as const,
  read: flowChart(
    'Read block',
    (s: TypedScope<{ formatted: { role: string; content: string }[] }>) => {
      s.formatted = [{ role: 'system', content: text }];
    },
    'read',
  ).build(),
});

async function command(
  stream: boolean,
  cacheLayout?: RunConfig['cacheLayout'],
  model = profile,
  disabled = false,
) {
  const bodies: Body[] = [];
  class Converse {
    constructor(readonly input: unknown) {}
  }
  class ConverseStream extends Converse {}
  const provider = bedrock({
    _commands: { Converse, ConverseStream },
    _client: {
      async send(cmd) {
        if (!(cmd instanceof Converse) || cmd instanceof ConverseStream !== stream)
          throw Error('wrong operation');
        bodies.push(cmd.input as Body);
        if (stream)
          return {
            stream: (async function* () {
              yield { contentBlockDelta: { delta: { text: 'done' } } };
              yield { messageStop: { stopReason: 'end_turn' } };
            })(),
          };
        return { output: { message: { content: [{ text: 'done' }] } }, stopReason: 'end_turn' };
      },
    },
  });
  const agent = Agent.create({
    provider: stream ? provider : { ...provider, stream: undefined },
    model,
    ...(disabled && { caching: 'off' as const }),
  })
    .system(base.text, { cache: 'always' })
    .tool(
      defineTool({
        name: 'lookup',
        description: 'Fixture lookup',
        inputSchema: { type: 'object', properties: {} },
        execute: () => 'ok',
      }),
    )
    .memory(memory('reference', 'Segment A.'))
    .memory(memory('details', 'Segment B.'))
    .configure(() => (cacheLayout ? { cacheLayout } : {}))
    .build();
  try {
    expect(await agent.run({ message: 'question' })).toBe('done');
  } finally {
    await agent.shutdown();
  }
  expect(bodies).toHaveLength(1);
  return bodies[0]!;
}

describe.each([false, true])('native stock Agent cache layout (stream %s)', (stream) => {
  it('uses two stable long points, short named memory and the original short tail', async () => {
    const body = await command(stream, both);
    expect(body.toolConfig.tools.at(-1)).toEqual(long);
    expect(body.system).toEqual([base, long, a, short, b]);
    expect(body.messages[0]!.content.at(-1)).toEqual(short);
  });
  it('preserves omission, omits a missing target and permits naming the final block', async () => {
    const ordinary = await command(stream);
    expect(ordinary.system).toEqual([base, short, { text: a.text + b.text }]);
    expect(await command(stream, { afterMemory: 'absent' })).toEqual(ordinary);
    expect((await command(stream, { afterMemory: 'details' })).system).toEqual([
      base,
      short,
      { text: a.text + b.text },
      short,
    ]);
  });
  it('obeys unsupported, short-only and cache-off routes', async () => {
    const plain = [{ text: base.text + a.text + b.text }];
    expect((await command(stream, both, 'unknown-route')).system).toEqual(plain);
    expect((await command(stream, both, profile, true)).system).toEqual(plain);
    const nova = await command(stream, both, 'amazon.nova-lite-v1:0');
    expect(nova.toolConfig.tools).toHaveLength(1);
    expect(nova.system).toEqual([base, short, a, short, b]);
  });
});
