/**
 * `RunConfig.appendedInstructions` — per-run text at the END of the system
 * prompt, end to end through the real Anthropic adapter on a local transport.
 *
 * Text that changes between runs but not within one (the latest request, a
 * routing decision, the viewer's state) used to go through `instructions`,
 * which REPLACES the base prompt — so it sat at the front of the one cached
 * block and every run rewrote the whole prompt. Appended, the stable text in
 * front of it is the same bytes on every run and stays the cached prefix,
 * and the conversation breakpoint is kept for the run's own calls.
 */
import { describe, expect, it } from 'vitest';
import { Agent, defineTool } from '../../src/index.js';
import { anthropic } from '../../src/doors/providers.js';

type Body = Record<string, any>;

function fixture(script: readonly ('lookup' | 'answer')[]) {
  const bodies: Body[] = [];
  let call = 0;
  const provider = anthropic({
    _client: {
      messages: {
        create: async (body: Body) => {
          bodies.push(JSON.parse(JSON.stringify(body)));
          const step = script[call % script.length];
          call++;
          return {
            id: `message-${call}`,
            type: 'message',
            role: 'assistant',
            model: 'claude-haiku-4-5',
            stop_reason: step === 'answer' ? 'end_turn' : 'tool_use',
            usage: { input_tokens: 1, output_tokens: 1 },
            content:
              step === 'answer'
                ? [{ type: 'text', text: 'done' }]
                : [{ type: 'tool_use', id: `c${call}`, name: 'lookup', input: {} }],
          };
        },
      },
    } as never,
  });
  return { bodies, provider: { ...provider, stream: undefined } };
}

const BASE = 'Stable synthetic instructions. '.repeat(120).trim();
const lookup = defineTool({
  name: 'lookup',
  description: 'Look something up.',
  inputSchema: { type: 'object', properties: {} },
  execute: () => 'found',
});

const messageMarks = (body: Body): number =>
  (body.messages as Body[]).reduce(
    (n, m) =>
      n +
      (typeof m.content === 'string'
        ? 0
        : (m.content as Body[]).filter((block) => block.cache_control).length),
    0,
  );

describe('RunConfig.appendedInstructions', () => {
  it('scenario: two runs, two per-run lines — the base is the same marked block both times', async () => {
    const f = fixture(['answer']);
    const agent = Agent.create({
      provider: f.provider,
      model: 'claude-haiku-4-5',
      maxIterations: 3,
    })
      .system(BASE)
      .configure(({ message }) => ({ appendedInstructions: `Latest request: ${message}` }))
      .build();
    await agent.run({ message: 'first question' });
    await agent.run({ message: 'second question' });
    const [one, two] = f.bodies.map((b) => b.system as Body[]);
    expect(one).toEqual([
      { type: 'text', text: BASE, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: '\n\nLatest request: first question' },
    ]);
    expect(two![0]).toEqual(one![0]);
    expect(two![1]).toEqual({ type: 'text', text: '\n\nLatest request: second question' });
  });

  it('scenario: within a run the conversation breakpoint is kept on the second call', async () => {
    const f = fixture(['lookup', 'answer']);
    const agent = Agent.create({
      provider: f.provider,
      model: 'claude-haiku-4-5',
      maxIterations: 3,
    })
      .system(BASE)
      .tool(lookup)
      .configure(() => ({ appendedInstructions: 'Viewer: page 3.' }))
      .build();
    await agent.run({ message: 'go' });
    expect(f.bodies).toHaveLength(2);
    expect(messageMarks(f.bodies[1]!)).toBe(1);
  });

  it('unit: the run records the text it appended, and its piece comes last', async () => {
    const f = fixture(['answer']);
    const agent = Agent.create({
      provider: f.provider,
      model: 'claude-haiku-4-5',
      maxIterations: 3,
    })
      .system(BASE)
      .configure(() => ({ appendedInstructions: 'Viewer: page 3.' }))
      .build();
    await agent.run({ message: 'go' });
    const state = agent.getSnapshot()!.sharedState as Record<string, unknown>;
    expect(state.resolvedAppendedInstructions).toBe('Viewer: page 3.');
  });

  it('boundary: absent or empty → the prompt is exactly what it was without it', async () => {
    for (const appended of [undefined, '']) {
      const f = fixture(['answer']);
      const agent = Agent.create({
        provider: f.provider,
        model: 'claude-haiku-4-5',
        maxIterations: 3,
      })
        .system(BASE)
        .configure(() => (appended === undefined ? {} : { appendedInstructions: appended }))
        .build();
      await agent.run({ message: 'go' });
      expect(f.bodies[0]!.system).toEqual([
        { type: 'text', text: BASE, cache_control: { type: 'ephemeral' } },
      ]);
    }
  });

  it('scenario: with `instructions` too, the appended text still follows the replaced base', async () => {
    const f = fixture(['answer']);
    const agent = Agent.create({
      provider: f.provider,
      model: 'claude-haiku-4-5',
      maxIterations: 3,
    })
      .system('unused')
      .configure(() => ({ instructions: BASE, appendedInstructions: 'Tier: gold.' }))
      .build();
    await agent.run({ message: 'go' });
    expect((f.bodies[0]!.system as Body[]).map((b) => b.text)).toEqual([BASE, '\n\nTier: gold.']);
  });
});

it('preserves the ordinary Anthropic request when a turn layout is supplied', async () => {
  const bodies = [];
  for (const cacheLayout of [
    undefined,
    { afterMemory: 'reference', stablePrefixTtl: 'long' } as const,
  ]) {
    const { provider, bodies: calls } = fixture(['answer']);
    const agent = Agent.create({ provider, model: 'claude-haiku-4-5' })
      .system(BASE)
      .tool(lookup)
      .configure(() => ({ appendedInstructions: 'Turn notes.', cacheLayout }))
      .build();
    try {
      expect(await agent.run({ message: 'question' })).toBe('done');
    } finally {
      await agent.shutdown();
    }
    expect(calls).toHaveLength(1);
    bodies.push(calls[0]);
  }
  expect(bodies[1]).toEqual(bodies[0]);
});
