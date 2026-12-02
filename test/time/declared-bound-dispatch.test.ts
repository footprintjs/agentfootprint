import { expect, it } from 'vitest';
import { Agent, allow, ask, checkInApproved, defineTool, isPaused } from '../../src/index.js';
import { pausedRequest } from '../helpers/pausedRequest.js';

const window = { from: '2026-11-13T18:00:00Z', to: '2026-11-13T18:45:00Z' };
const now = '2026-11-13T20:00:00Z';
const wire = { from: '2026-11-13T18:00:00.000Z', to: '2026-11-13T18:44:59.999Z' };

async function run({
  supplied = {},
  rewrite,
  pause,
}: {
  supplied?: Record<string, unknown>;
  rewrite?: string;
  pause?: 'full' | 'delta';
}) {
  const calls: Record<string, unknown>[] = [];
  let first = true;
  const builder = Agent.create({
    model: 'mock',
    commitValues: pause ?? 'delta',
    provider: {
      name: 'declared-bound-ruler',
      async complete() {
        const toolCalls = first ? [{ id: 'ruler', name: 'ruler', args: supplied }] : [];
        first = false;
        return {
          content: toolCalls.length === 0 ? 'Done.' : '',
          toolCalls,
          usage: { input: 0, output: 0 },
        };
      },
    },
  })
    .time({ zone: 'UTC' })
    .tool(
      defineTool({
        name: 'ruler',
        description: 'Read the UTC range.',
        inputSchema: {
          type: 'object',
          properties: { from: { type: 'string' }, to: { type: 'string' } },
        },
        askOrAssume: { from: { ask: 'From when?' }, to: { ask: 'Until when?' } },
        period: {
          maxRange: '45m',
          forms: [
            {
              kind: 'bounds',
              from: { argument: 'from', as: 'iso', resolution: 'ms' },
              to: { argument: 'to', as: 'iso', resolution: 'ms', edge: 'inclusive' },
            },
          ],
        },
        execute(args) {
          calls.push({ ...args });
          return 'read';
        },
      }),
    );
  if (rewrite !== undefined) {
    builder.toolMiddleware({
      name: 'update-bound',
      onToolCall: ({ args }) => allow({ ...args, to: rewrite }, 'Updated input.'),
    });
  }
  if (pause !== undefined) {
    builder.toolMiddleware({
      name: 'approve-ruler',
      onToolCall: () => ask({ question: 'Read this ruler?' }),
    });
  }
  const agent = builder.build();
  try {
    const result = await agent.run({ message: 'Read the selected range.', time: { now, window } });
    if (pause !== undefined) {
      if (!isPaused(result)) throw new Error('Expected middleware approval.');
      expect(calls).toEqual([]);
      await agent.resume(
        JSON.parse(JSON.stringify(result.checkpoint)),
        checkInApproved({ request: pausedRequest(result), by: 'test host' }),
      );
    }
    return { calls, rows: agent.findings() };
  } finally {
    await agent.shutdown();
  }
}

it('records a valid supplied bound and refuses malformed or over-cap supplied bounds', async () => {
  const valid = await run({ supplied: wire });
  expect(valid.calls).toEqual([wire]);
  expect(valid.rows).toContainEqual(
    expect.objectContaining({
      kind: 'call-window',
      how: 'bound',
      asked: window,
    }),
  );
  const malformed = await run({ supplied: { ...wire, to: '2026-11-13T18:44:59.999000Z' } });
  expect(malformed.calls).toEqual([]);
  expect(malformed.rows).toContainEqual(
    expect.objectContaining({
      kind: 'call-window',
      how: 'refused',
      refused: 'no-form-holds',
    }),
  );
  const tooLong = await run({ supplied: { ...wire, to: window.to } });
  expect(tooLong.calls).toEqual([]);
  expect(tooLong.rows).toContainEqual(
    expect.objectContaining({
      kind: 'call-window',
      how: 'refused',
      refused: 'over-max-range',
    }),
  );
});

it.each([undefined, 'full', 'delta'] as const)(
  'checks the actual arguments at dispatch with checkpoint encoding %s',
  async (pause) => {
    const mode = pause === undefined ? {} : { pause };
    expect((await run(mode)).calls).toEqual([wire]);
    const changed = await run({ ...mode, rewrite: '2026-11-13T18:44:59.998Z' });
    expect(changed.calls).toEqual([]);
    expect(changed.rows.filter((row) => row.kind === 'call')).toEqual([]);
  },
);
