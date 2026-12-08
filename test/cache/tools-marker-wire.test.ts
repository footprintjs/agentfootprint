/**
 * The tools breakpoint and the ontology instruction, end to end through the
 * real Anthropic adapter on a local transport — placement only, no savings.
 *
 *   • the `tools` breakpoint lands on the LAST tool of the served list, not
 *     the first (it used to be an injection count read as a wire index);
 *   • the ontology instruction is cacheable by default, so an agent with an
 *     ontology keeps its conversation breakpoint (it used to be 'never',
 *     which made the prefix uncacheable and withheld the tail marker).
 */
import { describe, expect, it } from 'vitest';
import { Agent, defineTool } from '../../src/index.js';
import { anthropic } from '../../src/doors/providers.js';
import { defineOntology } from '../../src/ontology/index.js';

type Body = Record<string, any>;

function fixture(script: readonly ('lookup_port' | 'answer')[]) {
  const bodies: Body[] = [];
  let call = 0;
  const provider = anthropic({
    _client: {
      messages: {
        create: async (body: Body) => {
          bodies.push(JSON.parse(JSON.stringify(body)));
          const step = script[Math.min(call, script.length - 1)];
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
                : [{ type: 'tool_use', id: `c${call}`, name: step, input: { q: 'p1' } }],
          };
        },
      },
    } as never,
  });
  return { bodies, provider: { ...provider, stream: undefined } };
}

const tool = (name: string) =>
  defineTool({
    name,
    description: `the ${name} tool`,
    inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
    execute: () => `${name} result`,
  });

const ONTOLOGY = defineOntology({
  id: 'fleet',
  version: '1',
  sources: { inventory: { meaning: 'the switch inventory export' } },
  nodes: {
    port: {
      meaning: 'a physical switch port',
      sources: [{ source: 'inventory', via: ['lookup_port'] }],
    },
  },
  edges: [],
});

const markedTools = (body: Body): number[] =>
  (body.tools as Body[]).flatMap((t, i) => (t.cache_control ? [i] : []));
const messageMarks = (body: Body): number =>
  (body.messages as Body[]).reduce(
    (n, m) =>
      n +
      (typeof m.content === 'string'
        ? 0
        : (m.content as Body[]).filter((block) => block.cache_control).length),
    0,
  );

describe('the tools breakpoint and the ontology instruction on the Anthropic wire', () => {
  it('three registry tools: the breakpoint is on the third, not the first', async () => {
    const f = fixture(['answer']);
    const agent = Agent.create({
      provider: f.provider,
      model: 'claude-haiku-4-5',
      maxIterations: 3,
    })
      .system('Stable synthetic instructions. '.repeat(120))
      .tool(tool('lookup_port'))
      .tool(tool('lookup_switch'))
      .tool(tool('lookup_ticket'))
      .build();
    await agent.run({ message: 'which port is down?' });
    const body = f.bodies[0]!;
    expect((body.tools as Body[]).map((t) => t.name).slice(0, 3)).toEqual([
      'lookup_port',
      'lookup_switch',
      'lookup_ticket',
    ]);
    expect(markedTools(body)).toEqual([(body.tools as Body[]).length - 1]);
  });

  it('an agent with an ontology keeps its conversation breakpoint on the second call', async () => {
    const f = fixture(['lookup_port', 'answer']);
    const agent = Agent.create({
      provider: f.provider,
      model: 'claude-haiku-4-5',
      maxIterations: 3,
    })
      .system('Stable synthetic instructions. '.repeat(120))
      .tool(tool('lookup_port'))
      .ontology(ONTOLOGY)
      .build();
    await agent.run({ message: 'which port is down?' });
    expect(f.bodies).toHaveLength(2);
    expect(JSON.stringify(f.bodies[1]!.system)).toContain('fleet');
    expect(messageMarks(f.bodies[1]!)).toBe(1);
  });
});
