import { describe, expect, it } from 'vitest';
import {
  Agent,
  allow,
  coverage,
  defineTool,
  describedResult,
  type LLMRequest,
  type TimeClaimDecision,
} from '../../../../src/index.js';
import { mock } from '../../../../src/llm-providers.js';
import { NoOpCacheStrategy } from '../../../../src/cache/index.js';

const day = { from: '2026-12-17T00:00:00Z', to: '2026-12-18T00:00:00Z' };
const through = '2026-12-17T23:59:59.999Z';
const late = '2026-12-17T23:00:00Z';
const answer = 'The reading applies to the whole day.';

type Mode =
  | 'native'
  | 'unchanged'
  | 'replace'
  | 'erase'
  | 'edit-read'
  | 'edit-held'
  | 'erase-facts'
  | 'edit-message'
  | 'coverage'
  | 'edit-coverage'
  | 'crossed'
  | 'no-receipt'
  | 'drop-retry'
  | 'drop-message';

async function run(
  mode: Mode,
  reactMode: 'dynamic' | 'dynamic-grouped' | 'dynamic-whole-pass' = 'dynamic',
) {
  const lost = mode === 'drop-retry';
  const provider = mock({
    chunkDelayMs: 0,
    replies: [
      { toolCalls: [{ id: 'one', name: 'read', args: {} }] },
      answer,
      'Only the last hour.',
    ],
  });
  const requests: LLMRequest[] = [];
  const stream = provider.stream.bind(provider);
  provider.stream = (request) => {
    requests.push(request);
    return stream(request);
  };
  const cache = new NoOpCacheStrategy();
  const builder = Agent.create({
    provider,
    model: 'mock',
    reactMode,
    ...(mode === 'no-receipt' && { recordReceipt: false }),
    ...((lost || mode === 'drop-message' || mode === 'edit-message') && {
      cacheStrategy: {
        name: cache.name,
        extractMetrics: cache.extractMetrics,
        async prepareRequest(request) {
          if (lost && requests.length < 2) return { request, markersApplied: [] };
          if (mode === 'edit-message') {
            const tool = request.messages.find((m) => m.role === 'tool');
            if (tool) Object.assign(tool, { content: 'Changed after the tool hook.' });
            return { request, markersApplied: [] };
          }
          return {
            request: { ...request, messages: request.messages.filter((m) => m.role !== 'tool') },
            markersApplied: [],
          };
        },
      },
    }),
  })
    .tool(
      defineTool({
        name: 'read',
        description: 'Measure latency',
        inputSchema: {
          type: 'object',
          properties: { start_time: { type: 'integer' }, end_time: { type: 'integer' } },
        },
        askOrAssume: { start_time: { ask: 'From when?' }, end_time: { ask: 'Until when?' } },
        period: {
          forms: [
            {
              kind: 'bounds',
              from: { argument: 'start_time', as: 'epoch-ms' },
              to: { argument: 'end_time', as: 'epoch-ms', edge: 'exclusive' },
            },
          ],
        },
        execute: () => {
          const period = {
            queried: { from: lost ? late : day.from, to: through },
            held: { from: day.from, to: through },
            readAt: day.to,
          };
          return mode === 'coverage' || mode === 'edit-coverage' || mode === 'crossed'
            ? coverage({ latency: 125 }, { checked: ['Lab'], period })
            : describedResult({
                facts: [{ entity: 'Lab', latency: 125 }],
                provenance: { source: 'meter', measuredAt: day.to },
                period,
              });
        },
      }),
    )
    .time({ zone: 'UTC' })
    .namesAndNumbersFromEvidence({
      posture: 'guard',
      timeClaim: {
        id: 'reading',
        tool: 'read',
        subject: 'Lab',
        metric: 'latency',
        unit: 'ms',
        aggregation: 'mean',
        revision: 'r1',
        allowed: () => true,
        read: (text) =>
          text === answer
            ? day
            : text === 'Only the last hour.'
            ? { from: late, to: day.to }
            : undefined,
      },
    });
  if (!lost && mode !== 'native' && mode !== 'no-receipt' && mode !== 'drop-message') {
    builder.toolMiddleware({
      name: 'adjust',
      onToolResult({ result }) {
        if (mode === 'replace') return allow({ changed: true }, 'Replace the result.');
        const body = result as { period: { queried: { from: string }; held: { from: string } } };
        if (mode === 'erase') Reflect.deleteProperty(body, 'period');
        if (mode === 'erase-facts') Reflect.deleteProperty(body, 'facts');
        if (mode === 'edit-coverage')
          (result as { af_coverage: typeof body }).af_coverage.period.queried.from = late;
        if (mode === 'crossed')
          Object.assign(body, {
            period: { queried: { from: late, to: through }, held: { from: day.from, to: through } },
          });
        if (mode === 'edit-read') body.period.queried.from = late;
        if (mode === 'edit-held') body.period.held.from = late;
        return allow();
      },
    });
  }
  const agent = builder.build();
  const checks: TimeClaimDecision[] = [];
  agent.on('agentfootprint.agent.evidence_checked', ({ payload }) => {
    if (payload.timeClaim) checks.push(payload.timeClaim);
  });
  try {
    await agent.run({
      message: 'What was the reading for the full day?',
      time: { now: day.to, window: day },
    });
    expect(requests).toHaveLength(lost ? 3 : 2);
    expect(checks).toHaveLength(lost ? 2 : 1);
    if (lost) {
      expect(requests[1].messages.find((m) => m.role === 'tool')?.content).toContain(late);
      expect(checks[0].status).toBe('overclaim');
    }
    const tool = requests.at(-1)?.messages.find((message) => message.role === 'tool');
    return { decision: checks[checks.length - 1], content: tool?.content };
  } finally {
    await agent.shutdown();
  }
}

describe('time evidence on the request that produced the answer', () => {
  it.each(['dynamic', 'dynamic-grouped', 'dynamic-whole-pass'] as const)(
    'a missing retry result cannot inherit the first proof in %s',
    async (mode) => {
      const { decision, content } = await run('drop-retry', mode);
      expect(content).toBeUndefined();
      expect(decision).toMatchObject({ status: 'not-checked', repair: 'unconfirmed' });
    },
  );
  it.each(['native', 'unchanged', 'coverage'] as const)(
    'recognizes a retained period through %s delivery',
    async (mode) => {
      const { decision, content } = await run(mode);
      expect(content).toContain('"period"');
      expect(decision).toMatchObject({ status: 'supported', read: day, held: day });
    },
  );
  it.each([
    'replace',
    'erase',
    'erase-facts',
    'edit-coverage',
    'crossed',
    'edit-message',
    'edit-read',
    'edit-held',
    'drop-message',
    'no-receipt',
  ] as const)('withholds support after %s', async (mode) => {
    const { decision, content } = await run(mode);
    if (mode === 'drop-message') expect(content).toBeUndefined();
    else if (mode === 'replace' || mode === 'erase') expect(content).not.toContain('"period"');
    else if (mode === 'erase-facts') {
      expect(content).toContain('"period"');
      expect(content).not.toContain('"facts"');
    } else if (mode === 'edit-message') expect(content).toBe('Changed after the tool hook.');
    else if (mode === 'no-receipt') expect(content).toContain('"period"');
    else expect(content).toContain(late);
    expect(decision.status).toBe('not-checked');
    expect(decision.read).toBeUndefined();
    expect(decision.line).toBeUndefined();
  });
});
