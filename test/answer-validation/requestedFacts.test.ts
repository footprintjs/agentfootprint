import { describe, expect, it } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  defineTool,
  describedResult,
  type AnswerCheck,
  type AnswerValidationOptions,
} from '../../src/index.js';
import { mock } from '../../src/providers.js';
import { assessAnswer, recordRun } from '../../src/observe.js';
import { conversationRedaction } from '../../src/doors/security.js';

type Plan = NonNullable<AnswerValidationOptions['requestedFacts']>;
const temperature = {
  field: 'tempF',
  checkId: 'temperature',
  origin: 'app',
  tool: 'weather',
} as const;
const rain = { field: 'rain', checkId: 'precipitation', origin: 'model', tool: 'weather' } as const;
const both: Plan = {
  requestId: 'station-r1',
  source: 'user-confirmed',
  items: [temperature, rain],
};
const complete = { tempF: 0, rain: false };
// The host's stored station record is independent of the tool-call prerequisite.
const reading = { record: 'station-snapshot', shows: 'support' } as const;
const pass: AnswerCheck = {
  id: 'precipitation',
  path: '/rain',
  disposition: 'checked-pass',
  comparedWith: reading,
};
const subject = 'private-station';
const unknown = { kind: 'unknown', reason: 'private explanation' };

interface Options {
  readonly mode?: 'observe' | 'enforce';
  readonly plan?: Plan | null;
  readonly lookup?: 'none' | 'failed' | 'empty' | 'multiple' | 'denied';
  readonly checks?: readonly AnswerCheck[];
  readonly redact?: boolean;
  readonly transform?: boolean;
}
async function run(draft: Record<string, unknown>, opts: Options = {}) {
  const tool = { toolCalls: [{ name: 'weather', id: 'read', args: {} }] };
  const replies = [
    ...(opts.lookup === 'none' ? [] : [tool]),
    ...(opts.lookup === 'multiple' ? [tool] : []),
    JSON.stringify(draft),
  ];
  const agent = Agent.create({
    model: 'mock',
    provider: mock({ replies, chunkDelayMs: 0 }),
    ...(opts.lookup === 'denied' && {
      permissionChecker: {
        name: 'station-access',
        check: async () => ({ result: 'deny' as const, rationale: 'policy' }),
      },
    }),
    ...(opts.redact && { redact: conversationRedaction({ keys: ['answerValidation'] }) }),
  })
    .tool(
      defineTool({
        name: 'weather',
        description: 'Station observation',
        inputSchema: { type: 'object', properties: {} },
        execute() {
          if (opts.lookup === 'failed') throw new Error('No station reading.');
          if (opts.lookup === 'empty') return [];
          return describedResult({
            facts: [{ entity: subject, ...complete }],
            provenance: { source: 'station', measuredAt: '2026-12-17T00:00:00Z' },
          });
        },
      }),
    )
    .outputSchema({
      parse(value: unknown) {
        return opts.transform ? { tempF: 0 } : value;
      },
    })
    .claims({
      tempF: { entity: subject, field: 'tempF' },
      rain: { entity: subject, field: 'rain' },
    })
    .answerValidation({
      id: 'station',
      version: '1',
      mode: opts.mode ?? 'enforce',
      agentChecks: ['claims'],
      ...(opts.plan !== null && { requestedFacts: opts.plan ?? both }),
      validate(value) {
        const v = value as Record<string, unknown>;
        return {
          checks: [
            {
              id: 'temperature',
              path: '/tempF',
              comparedWith: reading,
              disposition: v.tempF === complete.tempF ? 'checked-pass' : 'checked-fail',
            },
            ...(opts.checks ?? (v.rain === complete.rain ? [pass] : [])),
          ],
        };
      },
    })
    .build();
  const tokens: string[] = [];
  agent.on('agentfootprint.stream.token', (e) => tokens.push(e.payload.content));
  const rec = recordRun(agent);
  try {
    const output = await agent.run('Read the station.').catch((e: unknown) => e);
    const report = agent.answerValidation();
    const live = await agent.assessment();
    const stored = JSON.parse(JSON.stringify(rec.toRecording()));
    const saved = assessAnswer(stored);
    const coverage = report?.requestedFacts;
    return {
      output,
      tokens: tokens.join(''),
      live,
      saved,
      report,
      coverage,
      rain: coverage?.items[1],
      stored,
    };
  } finally {
    rec.stop();
    await agent.shutdown();
  }
}

describe('one trusted list and the typed answer this turn actually delivers', () => {
  it('keeps the optional contract and distinguishes the same answer to one or two requests', async () => {
    const draft = { tempF: 0 };
    const old = await run(draft, { plan: null });
    expect(old.report).not.toHaveProperty('requestedFacts');
    expect(old.saved.standing).toBe('known');
    const one = await run(draft, { plan: { ...both, source: 'app', items: [temperature] } });
    expect(one.coverage?.status).toBe('covered');
    expect(one.saved.standing).toBe('known');
    expect(one.saved.support?.scope?.fields).toEqual([
      { field: 'tempF', sources: ['application'], checkIndexes: [0] },
    ]);
    const two = await run(draft);
    expect(two.output).toBe(old.output);
    expect(two.report?.checks).toEqual(old.report?.checks);
    expect(two.report?.status).toBe('passed');
    expect(two.coverage).toMatchObject({
      source: 'user-confirmed',
      status: 'partial',
      items: [
        { field: 'tempF', origin: 'app', status: 'supported' },
        { field: 'rain', origin: 'model', status: 'omitted' },
      ],
    });
    expect(two.live?.standing).toBe('not-sure');
    expect(two.saved.standing).toBe('not-sure');
    expect(two.saved.reasons.map((r) => r.reason)).toContain('check-unreachable');
    expect(two.saved.reasons).toEqual(two.live?.reasons);
    expect(JSON.stringify(two.coverage)).not.toContain(subject);
    expect(two.stored.snapshot.sharedState.answerValidation.requestedFacts).toEqual(two.coverage);
  });
  it('records actual zero and false, with no extra checks or model-inferred obligations', async () => {
    const r = await run(complete);
    expect(r.output).toBe(JSON.stringify(complete));
    expect(r.report?.checked).toBe(2);
    expect(r.coverage?.status).toBe('covered');
    expect(r.rain?.status).toBe('supported');
    expect(r.saved.standing).toBe('known');
    const model = await run(
      { tempF: 0 },
      { plan: { ...both, source: 'model-proposed', items: [{ ...temperature, origin: 'model' }] } },
    );
    expect(model.coverage).toMatchObject({
      source: 'model-proposed',
      status: 'provisional',
      items: [{ status: 'supported' }],
    });
    expect(model.saved.standing).toBe('not-sure');
  });
  it('replays a parser correction without giving credit for an omitted field', async () => {
    const draft = { tempF: 75, rain: false };
    const one = await run(draft, { transform: true, plan: { ...both, items: [temperature] } });
    const two = await run(draft, { transform: true });
    for (const result of [one, two]) {
      expect(result.output).toBe('{"tempF":0}');
      expect(result.report?.parserHistory?.fields).toContainEqual({
        checkIndex: 0,
        change: 'changed',
      });
      expect(result.live?.parserHistory).toEqual(result.report?.parserHistory);
      expect(result.saved.parserHistory).toEqual(result.live?.parserHistory);
      expect(result.saved.support).toEqual(result.live?.support);
    }
    // The candidate was corrected but the earlier unsupported claim remains on record.
    expect(one.coverage?.status).toBe('covered');
    expect(one.saved.reasons.map((r) => r.reason)).toContain('unsupported-claim');
    expect(one.saved.standing).toBe('not-sure');
    expect(one.saved.support).toBeUndefined();
    expect(two.saved.reasons.map((r) => r.reason)).toContain('check-unreachable');
    expect(two.rain?.status).toBe('omitted');
    expect(two.saved.standing).toBe('not-sure');
    expect(two.saved.support).toBeUndefined();
  });
  it('uses the parsed candidate, and leaves a contradictory answer to its existing enforcer', async () => {
    expect((await run(complete, { transform: true })).rain?.status).toBe('omitted');
    const r = await run({ tempF: 0, rain: true });
    expect(r.rain?.status).toBe('contradiction');
    expect(r.report?.status).toBe('failed');
    expect(r.output).toBeInstanceOf(AnswerValidationError);
    expect(r.tokens).toBe('');
    const observed = await run({ tempF: 0, rain: true }, { mode: 'observe' });
    expect(observed.output).toBe('{"tempF":0,"rain":true}');
    expect(observed.saved.standing).toBe('not-sure');
  });
  it('defaults to a label and withholds only on the explicit strict policy', async () => {
    const observed = await run({ tempF: 0 }, { mode: 'observe' });
    expect(observed.output).toBe('{"tempF":0}');
    expect(observed.saved.standing).toBe('not-sure');
    const plan = { ...both, onGap: 'withhold' } as const;
    const strict = await run({ tempF: 0 }, { plan });
    expect(strict.output).toBeInstanceOf(AnswerValidationError);
    expect(strict.tokens).toBe('');
    expect(strict.report).toMatchObject({
      status: 'unverified',
      reason: 'requested-facts-incomplete',
    });
    expect((await run(complete, { plan })).output).toBe(JSON.stringify(complete));
  });
  it('keeps an acknowledged limitation distinct from a missing field beside a real reading', async () => {
    const r = await run({ tempF: 0, rain: unknown });
    expect(r.coverage?.items[0].status).toBe('supported');
    expect(r.rain).toMatchObject({ status: 'unknown', explained: true, lookup: 'returned' });
    expect(r.output).toBe(JSON.stringify({ tempF: 0, rain: unknown }));
    expect(r.saved.standing).toBe('not-sure');
    expect(JSON.stringify(r.report)).not.toContain(unknown.reason);
  });
  it.each([null, 'unknown', unknown])(
    'distinguishes explicit doubt from omission, including without a reading (%j)',
    async (value) => {
      const r = await run({ tempF: 0, rain: value }, { lookup: 'none' });
      expect(r.rain).toMatchObject({
        status: 'unknown',
        explained: value === unknown,
        lookup: 'no-lookup',
      });
      expect(JSON.stringify(r.coverage)).not.toContain(unknown.reason);
      expect(r.saved.standing).toBe('not-sure');
    },
  );
  it.each([
    [],
    [{ ...pass, id: 'other' }],
    [{ ...pass, path: '/tempF' }],
    [{ id: pass.id, path: pass.path, disposition: 'not-applicable' }],
    [{ id: pass.id, path: pass.path, disposition: 'checked-pass' }],
    [{ ...pass, comparedWith: { ...reading, shows: 'no-disagreement' } }],
  ] as const)(
    'requires an exact app comparison even when a tool agrees, case %#',
    async (...checks) => {
      const r = await run(complete, { checks });
      expect(r.rain?.status).toBe('unverified');
      expect(r.saved.standing).toBe('not-sure');
    },
  );
  it.each([
    ['none', 'no-lookup'],
    ['denied', 'not-run'],
    ['failed', 'failed'],
    ['multiple', 'unavailable'],
  ] as const)('does not treat %s as a fact', async (lookup, expected) => {
    expect((await run(complete, { lookup })).rain).toMatchObject({
      status: 'unverified',
      lookup: expected,
    });
  });
  it('requires positive no-match evidence on a successful lookup, separate from omission', async () => {
    const checks = [
      { id: pass.id, path: pass.path, disposition: 'not-applicable', lookup: 'no-match' },
    ] as const;
    const r = await run({ tempF: 0 }, { lookup: 'empty', checks });
    expect(r.rain).toMatchObject({ status: 'omitted', lookup: 'no-match' });
    expect((await run({ tempF: 0 }, { lookup: 'empty' })).rain?.lookup).toBe('returned');
    const failed = await run({ tempF: 0 }, { lookup: 'failed', checks });
    expect(failed.rain?.lookup).toBe('failed');
    expect(failed.report?.checks[1]).not.toHaveProperty('lookup');
  });
  it('a checked period cannot fill an omitted fact and a checked value cannot supply its missing time', async () => {
    const plan = {
      ...both,
      items: [temperature, { ...rain, time: { scope: 'day-1', checkId: 'period' } }],
    };
    const period = { ...pass, id: 'period' };
    expect((await run({ tempF: 0 }, { plan, checks: [period] })).rain).toMatchObject({
      status: 'omitted',
      time: 'supported',
    });
    expect((await run(complete, { plan })).rain).toMatchObject({
      status: 'unverified',
      time: 'unknown',
    });
    const conflict = await run(complete, {
      plan,
      checks: [{ ...period, disposition: 'checked-fail' }, pass],
    });
    expect(conflict.rain).toMatchObject({ status: 'unverified', time: 'contradiction' });
    expect(conflict.output).toBeInstanceOf(AnswerValidationError);
    expect((await run(complete, { plan, checks: [period, pass] })).coverage?.status).toBe(
      'covered',
    );
  });
  it('does not rebuild a protected report or describe it as covered', async () => {
    const r = await run({ tempF: 0 }, { redact: true });
    expect(r.stored.snapshot.sharedState.answerValidation).not.toHaveProperty('requestedFacts');
    expect(r.saved.standing).not.toBe('known');
    expect(JSON.stringify(r.stored)).not.toContain(both.requestId);
  });
});

describe('what survives in the report', () => {
  it('an edited summary cannot erase a missing or unassessed field or promote a model-only list', async () => {
    for (const r of [
      await run({ tempF: 0 }),
      await run(complete, { checks: [] }),
      await run(complete, { plan: { ...both, source: 'model-proposed' } }),
    ]) {
      const report = r.stored.snapshot.sharedState.answerValidation;
      report.requestedFacts.status = 'covered';
      expect(assessAnswer(r.stored).standing).toBe('not-sure');
    }
  });
  it('the complete list has exact references to the passed comparisons, even after reopen', async () => {
    const r = await run(complete);
    const report = r.stored.snapshot.sharedState.answerValidation;
    const [temperature, rain] = report.requestedFacts.items;
    expect(report.checks[temperature.checkIndex]).toMatchObject({
      id: 'temperature',
      path: '/tempF',
    });
    expect(report.checks[rain.checkIndex]).toMatchObject({ id: 'precipitation', path: '/rain' });
    rain.checkIndex = temperature.checkIndex;
    expect(assessAnswer(r.stored).standing).toBe('not-sure');
    report.requestedFacts.items.pop();
    expect(assessAnswer(r.stored).standing).toBe('not-sure');
  });
  it('an unsupported no-match assertion cannot override a reported pass', async () => {
    const r = await run(complete, { checks: [{ ...pass, lookup: 'no-match' }] });
    expect(r.report?.reason).toBe('invalid-validator-result');
    expect(r.rain?.status).toBe('unverified');
  });
  it('a rendered sentence can drop a checked part of a covered object', async () => {
    const r = await run(complete);
    const value = JSON.parse(String(r.output));
    const render = (includeRain: boolean) =>
      'Temperature ' +
      value.tempF +
      ' F.' +
      (includeRain ? ' Rain ' + (value.rain ? 'yes' : 'no') + '.' : '');
    expect(r.coverage?.status).toBe('covered');
    expect(render(true)).toBe('Temperature 0 F. Rain no.');
    expect(render(false)).toBe('Temperature 0 F.');
  });
});
