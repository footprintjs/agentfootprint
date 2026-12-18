import { describe, expect, it, vi } from 'vitest';
import { Agent, defineTool, toolFieldVerification } from '../../../src/index.js';
import { anthropic } from '../../../src/llm-providers.js';

const model = 'claude-sonnet-5-5';
const result = { tempF: 72 };
const text = JSON.stringify(result);

/** Exercise the shipped replay adapter. Only its transport and signatures are synthetic. */
function fixture(signed: boolean) {
  const bodies: string[] = [];
  const adapter = anthropic({
    _client: {
      messages: {
        async create(body: unknown) {
          bodies.push(JSON.stringify(body));
          const n = bodies.length;
          const lookup = n % 2 === 1;
          return {
            id: 'reply-' + n,
            type: 'message',
            role: 'assistant',
            model,
            content: [
              ...(signed ? [{ type: 'thinking', thinking: 'test', signature: 'sig-' + n }] : []),
              lookup
                ? { type: 'tool_use', id: 'call-' + n, name: 'weather', input: {} }
                : { type: 'text', text },
            ],
            stop_reason: lookup ? 'tool_use' : 'end_turn',
            usage: { input_tokens: 10, output_tokens: 5 },
          };
        },
      },
    } as never,
  });
  return { bodies, provider: { ...adapter, stream: undefined } };
}

describe('verification at the accepted request position', () => {
  it.each([
    { notes: false, signed: false },
    { notes: true, signed: false },
    { notes: false, signed: true },
    { notes: true, signed: true },
  ])(
    'keeps the committed result with notes=$notes and signed=$signed',
    async ({ notes, signed }) => {
      const { bodies, provider } = fixture(signed);
      const read = vi.fn((occurrence: string) => ({ occurrence, revision: '1', values: {} }));
      const builder = Agent.create({ model, provider }).tool(
        defineTool({
          name: 'weather',
          description: 'Read the temperature.',
          inputSchema: { type: 'object', properties: {} },
          execute: () => result,
        }),
      );
      if (notes) builder.findings();
      if (signed) builder.thinking({ budget: 2048 });
      const agent = builder
        .outputSchema({ parse: (value) => value })
        .answerVerification(
          toolFieldVerification({
            task: 'weather',
            source: { mode: 'tool', name: 'weather' },
            fields: [{ key: 'tempF', kind: 'measurement' }],
            projection: 'served',
            revision: '1',
            allowed: () => true,
            read,
          }),
        )
        .build();
      try {
        for (const n of [1, 3]) {
          await agent.run({ message: 'Read the temperature.' });
          expect(bodies).toHaveLength(n + 1);
          const request = bodies[n]!;
          const note = '[AgentFootprint findings DATA v1]';
          expect(request.split(note)).toHaveLength(1 + (notes ? (signed ? 2 : 1) : 0));
          expect(request).toContain('call-' + n);
          expect(request.includes('sig-' + n)).toBe(signed);
          expect(agent.answerValidation()?.checks).toMatchObject([
            { disposition: 'checked-pass', reason: 'matches-served' },
          ]);
          expect(read.mock.calls.at(-1)?.[0]).toBe('call-' + n);
        }
        expect(read).toHaveBeenCalledTimes(2);
      } finally {
        await agent.shutdown();
      }
    },
  );
});
