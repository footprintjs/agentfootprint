import { expect, it } from 'vitest';
import {
  Agent,
  allow,
  ask,
  checkInApproved,
  defineTool,
  isPaused,
  type PeriodForm,
} from '../../src/index.js';
import { pausedRequest } from '../helpers/pausedRequest.js';

const window = { from: '2026-11-13T18:00:00Z', to: '2026-11-13T18:45:00Z' };
const now = '2026-11-13T20:00:00Z';
const wire = { from: '2026-11-13T18:00:00.000Z', to: '2026-11-13T18:44:59.999Z' };

async function run({
  supplied = {},
  rewrite,
  pause,
  alternative,
  declared = true,
}: {
  supplied?: Record<string, unknown>;
  rewrite?: Record<string, unknown>;
  pause?: 'full' | 'delta';
  alternative?: 'lookback' | 'shared-exclusive' | 'shared-inclusive';
  declared?: boolean;
}) {
  const resolution = declared ? { resolution: 'ms' as const } : {};
  const bounds = {
    kind: 'bounds',
    from: { argument: 'from', as: 'iso', ...resolution },
    to: { argument: 'to', as: 'iso', edge: 'inclusive', ...resolution },
  } satisfies PeriodForm;
  const forms: PeriodForm[] = [bounds];
  if (alternative === 'lookback') {
    forms.push({ kind: 'lookback', argument: 'lookback', signed: false });
  } else if (alternative !== undefined) {
    forms.push({
      kind: 'bounds',
      from: { argument: 'from', as: 'iso' },
      to: {
        argument: 'to',
        as: 'iso',
        edge: alternative === 'shared-exclusive' ? 'exclusive' : 'inclusive',
      },
    });
  }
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
          properties: {
            from: { type: 'string' },
            to: { type: 'string' },
            lookback: { type: 'string' },
            region: { type: 'string' },
          },
        },
        askOrAssume: {
          from: { ask: 'From when?' },
          to: { ask: 'Until when?' },
          ...(alternative === 'lookback' && { lookback: { ask: 'How far back?' } }),
        },
        period: { maxRange: '45m', forms },
        execute(args) {
          calls.push({ ...args });
          return 'read';
        },
      }),
    );
  if (rewrite !== undefined) {
    builder.toolMiddleware({
      name: 'update-bound',
      onToolCall: ({ args }) => allow({ ...args, ...rewrite }, 'Updated input.'),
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
    const changed = await run({ ...mode, rewrite: { to: '2026-11-13T18:44:59.998Z' } });
    expect(changed.calls).toEqual([]);
    expect(changed.rows.filter((row) => row.kind === 'call')).toEqual([]);
  },
);

it.each([undefined, 'full', 'delta'] as const)(
  'checks competing period arguments at %s delivery',
  async (pause) => {
    const options = {
      ...(pause === undefined ? {} : { pause }),
      alternative: 'lookback' as const,
    };
    const supplied = await run({ ...options, supplied: { ...wire, lookback: '5m' } });
    const rewritten = await run({ ...options, supplied: wire, rewrite: { lookback: '5m' } });
    const clean = await run({ ...options, supplied: wire });
    const unrelated = await run({ ...options, supplied: wire, rewrite: { region: 'west' } });
    expect({
      supplied: supplied.calls,
      rewritten: rewritten.calls,
      clean: clean.calls,
      unrelated: unrelated.calls,
    }).toEqual({
      supplied: [],
      rewritten: [],
      clean: [wire],
      unrelated: [{ ...wire, region: 'west' }],
    });
    expect(supplied.rows.filter((row) => row.kind === 'call')).toEqual([]);
    expect(rewritten.rows.filter((row) => row.kind === 'call')).toEqual([]);
  },
);

it('refuses a malformed value supplied for an alternative period form', async () => {
  const report = await run({ supplied: { ...wire, lookback: 'invalid' }, alternative: 'lookback' });
  expect(report.calls).toEqual([]);
  expect(report.rows.filter((row) => row.kind === 'call')).toEqual([]);
});

it('checks competing interpretations when two forms share the same argument keys', async () => {
  const competing = await run({ supplied: wire, alternative: 'shared-exclusive' });
  const equivalent = await run({ supplied: wire, alternative: 'shared-inclusive' });
  expect({ competing: competing.calls, equivalent: equivalent.calls }).toEqual({
    competing: [],
    equivalent: [wire],
  });
});

it('preserves the ordinary dispatch of undeclared bounds with another period argument', async () => {
  const supplied = { ...wire, lookback: '5m' };
  const report = await run({ supplied, alternative: 'lookback', declared: false });
  expect(report.calls).toEqual([supplied]);
});
