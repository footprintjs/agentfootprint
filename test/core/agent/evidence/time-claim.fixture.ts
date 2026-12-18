import { vi } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  defineTool,
  describedResult,
  UnsupportedValuesError,
  type TimeClaimOptions,
  type TimeClaimDecision,
  type LLMRequest,
  type EvidencePosture,
} from '../../../../src/index.js';
import { mock } from '../../../../src/adapters/llm/MockProvider.js';
import { assessAnswer, recordRun } from '../../../../src/observe.js';

export const day = { from: '2026-12-17T00:00:00Z', to: '2026-12-18T00:00:00Z' };
export const hour = { from: '2026-12-17T23:00:00Z', to: day.to };
export const inclusiveDay = { from: day.from, to: '2026-12-17T23:59:59.999Z' };
export const inclusiveHour = { from: hour.from, to: inclusiveDay.to };
export const other = { from: '2026-12-16T00:00:00Z', to: '2026-12-16T23:59:59.999Z' };
export const full = 'The reading applies to all 24 hours.';
export const partial = 'The reading applies to only the final hour.';
export const unknown = 'No interval stated.';
export const claim: TimeClaimOptions = {
  id: 'reading',
  tool: 'read',
  subject: 'Lab',
  metric: 'latency',
  unit: 'ms',
  aggregation: 'mean',
  revision: 'r1',
  allowed: ({ toolCallId, callOccurrenceKey }) =>
    toolCallId === 'one' && callOccurrenceKey.length === 5,
  read: (text) =>
    text.startsWith(full)
      ? { ...day, durationStart: text.indexOf('24') }
      : text === partial
      ? hour
      : text === unknown
      ? null
      : undefined,
};
type Options = {
  posture?: EvidencePosture;
  number?: boolean;
  queried?: typeof inclusiveDay;
  held?: typeof inclusiveDay;
  first?: string;
  second?: string;
  opts?: Partial<TimeClaimOptions>;
  max?: number;
  noPeriod?: boolean;
  mode?: 'classic' | 'dynamic-grouped' | 'dynamic';
  dynamic?: boolean;
  typed?: 'shape' | 'pass' | 'veto' | 'observe';
  retries?: number;
  prompt?: string;
  transform?: (value: unknown) => unknown;
  disable?: boolean;
  raw?: boolean;
  fail?: boolean;
  duplicate?: boolean;
  plain?: boolean;
  withhold?: boolean;
  unsolicited?: boolean;
};

export async function run(o: Options = {}) {
  const requests: LLMRequest[] = [];
  const tokens: string[] = [];
  const events: {
    action: string;
    afterRevision: boolean;
    timeClaim?: TimeClaimDecision;
    unsupported: readonly unknown[];
  }[] = [];
  const call = { id: 'one', name: 'read', args: {} };
  const provider = mock({
    chunkDelayMs: 0,
    replies: [
      { toolCalls: o.duplicate ? [call, call] : [call] },
      o.first ?? full,
      { content: o.second ?? partial, ...(o.unsolicited && { toolCalls: [call] }) },
    ],
  });
  const stream = provider.stream.bind(provider);
  provider.stream = (req) => {
    requests.push(req);
    return stream(req);
  };
  const execute = vi.fn(() => {
    if (o.fail) throw new Error('Unavailable');
    return describedResult({
      facts: [{ entity: 'Lab', latency: 125 }],
      provenance: { source: 'fixture', measuredAt: day.to },
      ...(!o.noPeriod && {
        period: { queried: o.queried ?? inclusiveHour, held: o.held ?? inclusiveDay },
      }),
    });
  });
  const tool = defineTool({
    name: 'read',
    description: 'Measure latency',
    inputSchema: {
      type: 'object',
      properties: { start_time: { type: 'integer' }, end_time: { type: 'integer' } },
    },
    ...(!o.noPeriod && {
      askOrAssume: { start_time: { ask: 'From when?' }, end_time: { ask: 'Until when?' } },
      period: {
        forms: [
          {
            kind: 'bounds' as const,
            from: { argument: 'start_time', as: 'epoch-ms' as const },
            to: { argument: 'end_time', as: 'epoch-ms' as const, edge: 'exclusive' as const },
          },
        ],
      },
    }),
    execute,
  });
  const builder = Agent.create({
    provider,
    reactMode: o.mode,
    model: 'mock',
    maxIterations: o.max ?? 5,
    ...(o.withhold && { redact: { keys: ['history'] } }),
  });
  if (o.dynamic)
    builder
      .toolProvider({ id: 'runtime', list: () => [tool] })
      .inputsLayer()
      .resultsLayer();
  else builder.tool(tool);
  builder.time({ zone: 'UTC' }).namesAndNumbersFromEvidence({
    posture: o.posture,
    minDigits: 2,
    ...(!o.plain && { timeClaim: { ...claim, ...o.opts } }),
  });
  if (o.disable) builder.answerLayer(false);
  if (o.typed) {
    builder.outputSchema(
      { parse: o.transform ?? ((value) => value) },
      {
        retries: o.retries,
        jsonSchema: {
          type: 'object',
          properties: { scope: { type: 'string' } },
          required: ['scope'],
        },
      },
    );
    if (o.typed !== 'shape')
      builder.answerValidation({
        id: 'policy',
        version: '1',
        mode: o.typed === 'observe' ? 'observe' : 'enforce',
        agentChecks: ['names-and-numbers'],
        validate: () => ({
          checks: [
            {
              id: 'independent',
              disposition: o.typed === 'veto' ? 'checked-fail' : 'checked-pass',
            },
          ],
        }),
      });
  }
  const agent = builder.build();
  agent.on('agentfootprint.agent.evidence_checked', ({ payload }) => events.push(payload));
  agent.on('agentfootprint.stream.token', ({ payload }) => tokens.push(payload.content));
  const recorder = recordRun(agent);
  try {
    let answer: unknown;
    try {
      const input = {
        message:
          o.prompt ??
          (o.number
            ? 'What was the reading for the full 24 hours?'
            : 'What was the reading for the full day?'),
        time: { now: day.to, window: day },
      };
      answer = o.typed && !o.raw ? await agent.runTyped(input) : await agent.run(input);
    } catch (error) {
      if (!(error instanceof UnsupportedValuesError) && !(error instanceof AnswerValidationError))
        throw error;
      answer = error;
    }
    const assessment = await agent.assessment();
    const reopened = assessAnswer(JSON.parse(JSON.stringify(recorder.toRecording())));
    return {
      events,
      answer,
      requests,
      execute,
      tokens: tokens.join(''),
      assessment,
      reopened,
      report: agent.answerValidation(),
    };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}
