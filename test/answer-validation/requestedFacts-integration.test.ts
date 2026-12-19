import { describe, expect, it } from 'vitest';
import {
  Agent,
  defineTool,
  describedResult,
  toolFieldVerification,
  type AnswerValidationOptions,
} from '../../src/index.js';
import { mock } from '../../src/providers.js';
import { assessAnswer, recordRun } from '../../src/observe.js';
import { routeVerification } from '../../src/answer-validation/verification/index.js';
import { resolveAnswerValidation } from '../../src/answer-validation/validate.js';
import { claim, day, inclusiveDay } from '../core/agent/evidence/time-claim.fixture.js';

const field = {
  field: 'tempF',
  origin: 'app',
  checkId: 'tempF:served-measurement@1',
  tool: 'weather',
} as const;
const plan = { requestId: 'station-r1', source: 'app', items: [field] } as const;
const base: AnswerValidationOptions = {
  id: 'station',
  version: '1',
  mode: 'enforce',
  agentChecks: ['claims'],
  requestedFacts: plan,
  validate(value) {
    return {
      checks: [
        {
          id: 'range',
          path: '/tempF',
          disposition:
            typeof (value as { tempF?: unknown }).tempF === 'number'
              ? 'checked-pass'
              : 'checked-fail',
        },
      ],
    };
  },
};

describe('requested facts and existing STAND checks', () => {
  it.each([true, false])(
    'binds the exact served field comparison, authorized %s',
    async (allowed) => {
      const setup = toolFieldVerification({
        task: 'reading',
        revision: 'r1',
        fields: [{ key: 'tempF', kind: 'measurement' }],
        projection: 'served',
        source: { mode: 'tool', name: 'weather' },
        allowed: () => allowed,
        read: (occurrence) => ({ occurrence, revision: 'r1', values: {} }),
      });
      const agent = Agent.create({
        model: 'mock',
        provider: mock({
          replies: [{ toolCalls: [{ name: 'weather', id: 'one', args: {} }] }, '{"tempF":72}'],
        }),
      })
        .tool(
          defineTool({
            name: 'weather',
            description: 'Read a station',
            inputSchema: { type: 'object', properties: {} },
            execute: () => ({ tempF: 72 }),
          }),
        )
        .claims({ tempF: { entity: 'station', field: 'tempF' } })
        .outputSchema({ parse: (v) => v })
        .answerVerification({ ...setup, base })
        .build();
      try {
        await agent.run('Temperature?').catch(() => undefined);
        const report = agent.answerValidation();
        expect(report?.toolFieldSource).toBe('served');
        expect(report?.checks.find((c) => c.id === field.checkId)?.disposition).toBe(
          allowed ? 'checked-pass' : 'unreachable',
        );
        expect(report?.requestedFacts?.status).toBe(allowed ? 'covered' : 'partial');
        expect(report?.requestedFacts?.items[0].status).toBe(allowed ? 'supported' : 'unverified');
        expect(report?.status).toBe(allowed ? 'passed' : 'unverified');
      } finally {
        await agent.shutdown();
      }
    },
  );

  it('retains a native supported interval separately when the measured value was left out', async () => {
    const reply = '{"scope":"day"}';
    const agent = Agent.create({
      model: 'mock',
      provider: mock({ replies: [{ toolCalls: [{ name: 'read', id: 'one', args: {} }] }, reply] }),
    })
      .tool(
        defineTool({
          name: 'read',
          description: 'Read latency',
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
          execute: () =>
            describedResult({
              facts: [{ entity: 'Lab', latency: 125 }],
              provenance: { source: 'fixture', measuredAt: day.to },
              period: { queried: inclusiveDay, held: inclusiveDay },
            }),
        }),
      )
      .time({ zone: 'UTC' })
      .namesAndNumbersFromEvidence({
        posture: 'rails',
        timeClaim: { ...claim, read: (text) => (text === reply ? day : undefined) },
      })
      .claims({ latency: { entity: 'Lab', field: 'latency' } })
      .outputSchema({ parse: (v) => v })
      .answerValidation({
        ...base,
        requestedFacts: {
          ...plan,
          items: [{ field: 'latency', origin: 'app', checkId: 'measurement', tool: 'read' }],
        },
        validate: (value) => ({
          checks: [
            {
              id: 'scope',
              path: '/scope',
              disposition:
                (value as { scope?: string }).scope === 'day' ? 'checked-pass' : 'checked-fail',
            },
          ],
        }),
      })
      .build();
    const recorder = recordRun(agent);
    try {
      expect(
        await agent.run({
          message: 'Report latency for the full day.',
          time: { now: day.to, window: day },
        }),
      ).toBe(reply);
      expect(agent.answerValidation()?.requestedFacts?.items[0].status).toBe('omitted');
      const saved = assessAnswer(JSON.parse(JSON.stringify(recorder.toRecording())));
      expect(saved.timeScope?.at(-1)?.status).toBe('supported');
      expect(saved.standing).toBe('not-sure');
    } finally {
      recorder.stop();
      await agent.shutdown();
    }
  });
});

describe('bounded selection before the run', () => {
  it('detaches the whole request including time and nested items', () => {
    const item = { ...field, time: { scope: 'interval', checkId: 'when' } };
    const options = { ...plan, items: [item] };
    const resolved = resolveAnswerValidation({ ...base, requestedFacts: options });
    item.time.scope = 'different';
    options.items.length = 0;
    expect(resolved.requestedFacts?.items[0].time?.scope).toBe('interval');
    expect(Object.isFrozen(resolved.requestedFacts?.items[0].time)).toBe(true);
  });
  it.each([
    { source: 'inferred' },
    { items: [] },
    { items: new Array(1) },
    { items: [field, field] },
    { items: [field, { ...field, field: 'rain' }] },
    { items: [{ ...field, field: 'a.b' }] },
    { items: [{ ...field, origin: 'inferred' }] },
    { items: [{ ...field, checkId: 'agent:claims:rain' }] },
    { items: [{ ...field, time: { scope: '', checkId: 'period' } }] },
    { items: [{ ...field, time: { scope: 'day', checkId: field.checkId } }] },
    { requestId: 'r'.repeat(129) },
    { onGap: 'other' },
    { requestId: 'r', extra: true },
  ])('rejects an invalid or ambiguous declaration %#', (bad) => {
    const requestedFacts = { ...plan, ...bad } as typeof plan;
    expect(() => resolveAnswerValidation({ ...base, requestedFacts })).toThrow();
  });
  it('accepts 32 entries, refuses a 33rd and never reads a getter', () => {
    const items = Array.from({ length: 32 }, (_, i) => ({
      ...field,
      field: 'field' + i,
      checkId: 'check' + i,
    }));
    const resolve = () => resolveAnswerValidation({ ...base, requestedFacts: { ...plan, items } });
    expect(resolve().requestedFacts?.items).toHaveLength(32);
    items.push({ ...field, field: 'rain', checkId: 'rain' });
    expect(resolve).toThrow();
    items.length = 1;
    let reads = 0;
    Object.defineProperty(items[0], 'field', {
      get() {
        reads++;
        return 'rain';
      },
    });
    expect(resolve).toThrow();
    expect(reads).toBe(0);
  });
  it('rejects a disabled answer layer, missing claims and conflicting enforcement before work', () => {
    const builder = () =>
      Agent.create({ model: 'mock', provider: mock({ reply: 'unused' }) })
        .outputSchema({ parse: (v) => v })
        .answerValidation(base);
    expect(() =>
      builder()
        .claims({ rain: { entity: 'town', field: 'rain' } })
        .build(),
    ).toThrow(/requestedFacts/);
    expect(() =>
      builder()
        .claims({ tempF: { entity: 'town', field: 'tempF' } })
        .answerLayer(false)
        .build(),
    ).toThrow(/requestedFacts/);
    expect(() => resolveAnswerValidation({ ...base, agentChecks: undefined })).toThrow(
      /requestedFacts/,
    );
    expect(() =>
      resolveAnswerValidation({
        ...base,
        mode: 'observe',
        requestedFacts: { ...plan, onGap: 'withhold' },
      }),
    ).toThrow(/requestedFacts/);
  });
});

describe('a field comparison cannot replace a trusted target', () => {
  const policy = toolFieldVerification({
    task: 'station',
    revision: 'r1',
    fields: [{ key: 'city', kind: 'text' }],
    source: { mode: 'tool', name: 'weather' },
    projection: 'served',
    target: { field: 'city', argument: 'location', value: 'Boston' },
    allowed: () => true,
    read: (occurrence) => ({ occurrence, revision: 'r1', values: {} }),
  });
  function build(checkId: string, city: string) {
    return Agent.create({
      model: 'mock',
      provider: mock({
        replies: [
          { toolCalls: [{ name: 'weather', id: 'one', args: { location: city } }] },
          JSON.stringify({ city }),
        ],
      }),
    })
      .tool(
        defineTool({
          name: 'weather',
          description: 'Read weather',
          inputSchema: { type: 'object', properties: { location: { type: 'string' } } },
          execute: () => ({ city }),
        }),
      )
      .claims({ city: { entity: 'station', field: 'city' } })
      .outputSchema({ parse: (v) => v })
      .answerVerification({
        ...policy,
        base: {
          ...base,
          mode: 'observe',
          requestedFacts: { ...plan, items: [{ ...field, field: 'city', checkId }] },
          validate: (answer) => ({
            checks: [
              {
                id: 'shape',
                disposition:
                  typeof (answer as { city: unknown }).city === 'string'
                    ? 'checked-pass'
                    : 'checked-fail',
              },
            ],
          }),
        },
      })
      .build();
  }
  it.each(['target-argument', 'target-returned'])(
    'rejects the tool-only %s as a field verifier',
    (id) => {
      expect(() => build(id + ':served-' + id + '@1', 'Boston')).toThrow(/requestedFacts/);
    },
  );
  it.each(['Boston', 'SF'])(
    'compares city %s to the trusted request as well as the served reading',
    async (city) => {
      const checkId = 'city:served-text@1';
      const agent = build(checkId, city);
      try {
        await agent.run('Read the selected station.');
        const report = agent.answerValidation();
        expect(report?.checks.find((c) => c.id === checkId)?.disposition).toBe('checked-pass');
        expect(report?.status).toBe(city === 'Boston' ? 'passed' : 'failed');
        expect(report?.requestedFacts?.status).toBe(city === 'Boston' ? 'covered' : 'partial');
      } finally {
        await agent.shutdown();
      }
    },
  );
});

describe('time scope needs a period comparison', () => {
  it.each(['served', 'host'] as const)(
    'does not let a %s temperature prove the requested day',
    (mode) => {
      const setup = toolFieldVerification({
        task: 'station',
        revision: 'r1',
        fields: [{ key: 'tempF', kind: 'measurement' }],
        source: { mode: 'tool', name: 'weather' },
        ...(mode === 'served' && { projection: 'served' as const }),
        allowed: () => true,
        read: (occurrence) => ({ occurrence, revision: 'r1', values: { tempF: 72 } }),
      });
      const configure = (periodId: string) =>
        routeVerification({
          ...setup,
          base: {
            ...base,
            requestedFacts: {
              ...plan,
              items: [
                { ...field, checkId: 'range', time: { scope: 'tomorrow', checkId: periodId } },
              ],
            },
          },
        });
      expect(() =>
        configure(mode === 'served' ? field.checkId : 'tempF:tool-measurement@1'),
      ).toThrow(/period comparison/);
      expect(() => configure('app-period')).not.toThrow();
    },
  );
});
