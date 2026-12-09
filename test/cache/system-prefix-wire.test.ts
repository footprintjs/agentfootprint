/**
 * The system breakpoint, end to end through the real Anthropic adapter on a
 * local transport — placement only, no savings.
 *
 * The cache decision said "system stable prefix (1 entries, ending at base
 * system prompt)" while the adapter cached the WHOLE prompt in one block, so
 * a line that changes every call rewrote the stable text in front of it. The
 * prompt now goes out as two blocks: the stable prefix, marked, and the rest.
 */
import { describe, expect, it } from 'vitest';
import { Agent } from '../../src/index.js';
import { defineInstruction } from '../../src/injection-engine.js';
import { anthropic } from '../../src/doors/providers.js';

type Body = Record<string, any>;

function fixture() {
  const bodies: Body[] = [];
  const provider = anthropic({
    _client: {
      messages: {
        create: async (body: Body) => {
          bodies.push(JSON.parse(JSON.stringify(body)));
          return {
            id: `message-${bodies.length}`,
            type: 'message',
            role: 'assistant',
            model: 'claude-haiku-4-5',
            stop_reason: 'end_turn',
            usage: { input_tokens: 1, output_tokens: 1 },
            content: [{ type: 'text', text: 'done' }],
          };
        },
      },
    } as never,
  });
  return { bodies, provider: { ...provider, stream: undefined } };
}

const BASE = 'Stable synthetic instructions. '.repeat(120).trim();

describe('the system breakpoint on the Anthropic wire', () => {
  it('a stable base followed by a per-call line: two blocks, only the base is marked', async () => {
    const f = fixture();
    const agent = Agent.create({
      provider: f.provider,
      model: 'claude-haiku-4-5',
      maxIterations: 2,
    })
      .system(BASE)
      .instruction(defineInstruction({ id: 'clock', prompt: 'The time is 09:41.', cache: 'never' }))
      .build();
    await agent.run({ message: 'hello' });
    const system = f.bodies[0]!.system as Body[];
    expect(system).toHaveLength(2);
    expect(system[0]).toEqual({
      type: 'text',
      text: BASE,
      cache_control: { type: 'ephemeral' },
    });
    expect(system[1]).toEqual({ type: 'text', text: '\n\nThe time is 09:41.' });
    // The model reads the same prompt it always did: the blocks concatenate to it.
    expect(system.map((block) => block.text).join('')).toBe(`${BASE}\n\nThe time is 09:41.`);
  });

  it('everything stable: one marked block, exactly as before', async () => {
    const f = fixture();
    const agent = Agent.create({
      provider: f.provider,
      model: 'claude-haiku-4-5',
      maxIterations: 2,
    })
      .system(BASE)
      .instruction(defineInstruction({ id: 'tone', prompt: 'Be brief.', cache: 'always' }))
      .build();
    await agent.run({ message: 'hello' });
    expect(f.bodies[0]!.system).toEqual([
      { type: 'text', text: `${BASE}\n\nBe brief.`, cache_control: { type: 'ephemeral' } },
    ]);
  });

  it('the per-call line FIRST in a no-base agent: nothing is stable, so nothing is marked', async () => {
    const f = fixture();
    const agent = Agent.create({
      provider: f.provider,
      model: 'claude-haiku-4-5',
      maxIterations: 2,
    })
      .instruction(defineInstruction({ id: 'clock', prompt: 'The time is 09:41.', cache: 'never' }))
      .instruction(defineInstruction({ id: 'tone', prompt: BASE, cache: 'always' }))
      .build();
    await agent.run({ message: 'hello' });
    const system = f.bodies[0]!.system;
    expect(JSON.stringify(system)).not.toContain('cache_control');
  });
});
