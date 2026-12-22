import { expect, it } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  Sequence,
  coverage,
  defineTool,
  isPaused,
  pauseHere,
  toolFieldVerification,
} from '../../../src/index.js';
import { mock } from '../../../src/providers.js';

type Case = {
  context: 'normal' | 'redacted' | 'mounted' | 'missing-pin' | 'changed-id';
  directFirst?: boolean;
  served?: boolean;
  observe?: boolean;
  change?: 'value' | 'withdrawn' | 'stale' | 'duplicate';
};

async function mixed({ context, directFirst, served, observe, change }: Case) {
  const body = { restarted: false, temperature: 21 };
  const asked = { log: ['A'] };
  const lookup = { id: 'lookup', name: 'audit', args: asked };
  const ask = { toolCalls: [{ id: 'operator', name: 'ask', args: {} }] };
  const search = { key: 'restarted', kind: 'boolean', from: 'search', asked } as const;
  const direct = { key: 'temperature', kind: 'measurement', from: 'reading' } as const;
  const reads: string[] = [];
  const paused = context === 'missing-pin' || context === 'changed-id';
  let grant = true;
  const agent = Agent.create({
    model: 'offline',
    ...(context === 'redacted' && { redact: { keys: ['customerCard'] } }),
    provider: mock({
      thinkingMs: 0,
      chunkDelayMs: 0,
      replies: [
        { toolCalls: change === 'duplicate' ? [lookup, { ...lookup, id: 'other' }] : [lookup] },
        ...(paused ? [ask] : []),
        { content: JSON.stringify(body) },
      ],
    }),
  })
    .tool(
      defineTool({
        name: 'audit',
        description: 'Read audit logs',
        inputSchema: {
          type: 'object',
          properties: { log: { type: 'array', items: { type: 'string' } } },
        },
        search: {
          source: { what: 'the logs', said: ['logs'] },
          subject: { what: 'restart requests', said: ['restart'] },
          arguments: [{ name: 'log', role: 'population' }],
          complete: 'within-arguments',
        },
        execute: () => coverage(body, { checked: 'declared' }),
      }),
    )
    .tool(
      defineTool({
        name: 'ask',
        description: 'Request confirmation',
        inputSchema: { type: 'object', properties: {} },
        execute: () => pauseHere({ question: 'Continue?' }),
      }),
    )
    .outputSchema({ parse: (v) => v })
    .answerVerification({
      ...toolFieldVerification({
        task: 'status',
        revision: 'r1',
        source: { mode: 'tool', name: 'audit' },
        ...(served && { projection: 'served' as const }),
        fields: directFirst ? [direct, search] : [search, direct],
        allowed: (id) => grant && (id === undefined || id === 'lookup' || id === 'other'),
        read: (occurrence) => {
          reads.push(occurrence);
          if (change === 'withdrawn') grant = false;
          return {
            occurrence,
            revision: change === 'stale' ? 'r0' : 'r1',
            values: change === 'value' ? { ...body, temperature: 22 } : body,
          };
        },
      }),
      base: {
        id: 'shape',
        version: '1',
        mode: observe ? 'observe' : 'enforce',
        validate: () => ({ checks: [{ id: 'object', disposition: 'checked-pass' }] }),
      },
    })
    .build();
  try {
    let delivered = false;
    let report;
    try {
      const output =
        context === 'mounted'
          ? await Sequence.create().step('audit', agent).build().run({ message: 'Any restarts?' })
          : await agent.run('Any restarts?');
      if (paused) {
        if (!isPaused(output)) throw new Error('Expected a pause after the search');
        const checkpoint = JSON.parse(JSON.stringify(output.checkpoint));
        if (!served) expect(checkpoint.sharedState.searchResumePin).toBeDefined();
        if (context === 'changed-id')
          checkpoint.sharedState.toolCallLedger.calls[0].callId = 'other';
        else delete checkpoint.sharedState.searchResumePin;
        expect(isPaused(await agent.resume(checkpoint, 'Approved'))).toBe(false);
      } else expect(isPaused(output)).toBe(false);
      delivered = true;
      report = agent.answerValidation();
    } catch (error) {
      if (!(error instanceof AnswerValidationError)) throw error;
      report = error.report;
    }
    if (!report) throw new Error('Missing verification report');
    return {
      delivered,
      reads,
      search: report.checks.find((row) => row.path === '/restarted'),
      reading: report.checks.find((row) => row.path === '/temperature'),
    };
  } finally {
    await agent.shutdown();
  }
}

const verified = { disposition: 'checked-pass', reason: 'matches-read' };
const missing = { disposition: 'unreachable', reason: 'missing-evidence' };
it('refuses to read an unrelated authorized call in place of a restored search', async () => {
  expect(await mixed({ context: 'changed-id' })).toMatchObject({
    delivered: false,
    reads: [],
    search: missing,
    reading: missing,
  });
});
it('shares one authorized reading when both fields can be checked', async () => {
  expect(await mixed({ context: 'normal' })).toMatchObject({
    delivered: true,
    reads: ['lookup'],
    search: verified,
    reading: verified,
  });
});
for (const context of ['redacted', 'mounted', 'missing-pin'] as const) {
  it.each([false, true])(
    `keeps the direct reading in a ${context} run, direct first=%s`,
    async (directFirst) => {
      expect(await mixed({ context, directFirst })).toMatchObject({
        delivered: false,
        reads: ['lookup'],
        search: missing,
        reading: verified,
      });
    },
  );
  it(`never falls back to host values for a ${context} served projection`, async () => {
    expect(await mixed({ context, served: true })).toMatchObject({
      delivered: false,
      reads: [],
      search: missing,
      reading: missing,
    });
  });
}
it('observes a wrong direct reading even when the search cannot be restored', async () => {
  expect(await mixed({ context: 'missing-pin', observe: true, change: 'value' })).toMatchObject({
    delivered: true,
    reads: ['lookup'],
    search: missing,
    reading: { disposition: 'checked-fail', reason: 'differs-from-read' },
  });
});
it.each(['withdrawn', 'stale', 'duplicate'] as const)(
  'requires one current, authorized reading (%s)',
  async (change) => {
    expect(await mixed({ context: 'redacted', change })).toMatchObject({
      delivered: false,
      reads: change === 'duplicate' ? [] : ['lookup'],
      search: { disposition: 'unreachable' },
      reading: { disposition: 'unreachable' },
    });
  },
);
