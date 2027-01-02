import { describe, expect, it } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  defineTool,
  describedResult,
  type AnswerCheck,
  type AnswerValidationReport,
} from '../../../src/index.js';
import { mock } from '../../../src/providers.js';
import { assessAnswer, recordRun } from '../../../src/observe.js';
import { explainRequestedFacts } from '../../../src/answer-validation/explanation/index.js';

const excuse = 'I called the rain service three times and it timed out every time.';
const unknown = { kind: 'unknown', reason: excuse };
const temp = {
  field: 'tempF',
  origin: 'app',
  checkId: 'temperature',
  tool: 'thermometer',
} as const;
const rain = {
  field: 'rain',
  origin: 'app',
  checkId: 'precipitation',
  tool: 'rain_sensor',
} as const;
const authorize = (field: string) =>
  field === 'tempF'
    ? { label: 'temperature', scoped: true, unit: '°F' }
    : { label: 'rain', scoped: true };
const call = (name: string, id: string) => ({ toolCalls: [{ name, id, args: {} }] });

type Outcome = 'failed' | 'returned' | 'empty' | 'denied';
interface Trial {
  outcomes?: Outcome[];
  temperature?: number | string;
  answer?: unknown;
  strict?: boolean;
  rainOnly?: boolean;
  noMatch?: boolean;
  duplicate?: boolean;
  incomplete?: boolean;
  period?: boolean;
  observe?: boolean;
  periodCheck?: AnswerCheck['disposition'];
  scopeCheck?: AnswerCheck['disposition'];
  provisional?: boolean;
}

async function trial(opts: Trial = {}) {
  const { outcomes = [], answer = unknown, temperature = 72 } = opts;
  const draft = JSON.stringify({ tempF: temperature, ...(answer !== 'omit' && { rain: answer }) });
  let ran = 0;
  const provider = mock({
    thinkingMs: 0,
    chunkDelayMs: 0,
    replies: [
      call(temp.tool, 'thermometer-id'),
      ...outcomes.map((_, i) => call(rain.tool, opts.duplicate ? 'dup' : 'private-id-' + i)),
      draft,
    ],
  });
  const station = (name: string, value: object) =>
    defineTool({
      name,
      description: 'One reading at noon',
      inputSchema: { type: 'object', properties: {} },
      execute() {
        if (name === rain.tool) {
          const outcome = outcomes[ran++];
          if (outcome === 'failed') throw new Error('private exception');
          if (outcome === 'empty') return [];
        }
        return describedResult({
          facts: [{ entity: 'private-station', ...value }],
          provenance: { source: name, measuredAt: '2026-12-18T12:00:00Z' },
        });
      },
    });
  const agent = Agent.create({
    provider,
    model: 'mock',
    ...(outcomes.includes('denied') && {
      permissionChecker: {
        name: 'policy',
        check: async () => ({ result: 'deny' as const, rationale: 'private rationale' }),
      },
    }),
  })
    .tool(station(temp.tool, { tempF: temperature }))
    .tool(station(rain.tool, { rain: false }))
    .claims({
      tempF: { entity: 'private-station', field: 'tempF' },
      rain: { entity: 'private-station', field: 'rain' },
    })
    .outputSchema({ parse: (v) => v })
    .answerValidation({
      id: 'weather',
      version: '1',
      agentChecks: ['claims'],
      ...(opts.observe && { mode: 'observe' }),
      ...(opts.incomplete && { limits: { maxToolCalls: 1 } }),
      requestedFacts: {
        requestId: 'private-request',
        source: opts.provisional ? 'model-proposed' : 'app',
        items: opts.rainOnly
          ? [rain]
          : [temp, opts.period ? { ...rain, time: { scope: 'noon', checkId: 'at-noon' } } : rain],
        onGap: opts.strict ? 'withhold' : 'label',
      },
      validate(v) {
        const checks: AnswerCheck[] = [
          {
            id: temp.checkId,
            path: '/tempF',
            comparedWith: { record: 'midday-reading', shows: 'support' },
            disposition:
              (v as { tempF: unknown }).tempF === temperature ? 'checked-pass' : 'checked-fail',
          },
        ];
        if (answer === false && outcomes.includes('returned'))
          checks.push({
            id: rain.checkId,
            path: '/rain',
            comparedWith: { record: 'rain-reading', shows: 'support' },
            disposition: (v as { rain: unknown }).rain === false ? 'checked-pass' : 'checked-fail',
          });
        else if (opts.noMatch)
          checks.push({
            id: rain.checkId,
            path: '/rain',
            disposition: 'not-applicable',
            lookup: 'no-match',
          });
        if (opts.periodCheck)
          checks.push({
            id: 'at-noon',
            path: '/rain',
            disposition: opts.periodCheck,
            ...(opts.periodCheck === 'checked-pass' && {
              comparedWith: { record: 'reading-time', shows: 'support' as const },
            }),
          });
        if (opts.scopeCheck)
          checks.push({ id: 'subject', path: '/rain', disposition: opts.scopeCheck });
        return { checks };
      },
    })
    .answerLayer()
    .build();
  const recording = recordRun(agent);
  try {
    const result = await agent.run('Read the station.').catch((e: unknown) => e);
    if (opts.strict) expect(result).toBeInstanceOf(AnswerValidationError);
    else expect(result).toBe(draft);
    const content = typeof result === 'string' ? result : undefined;
    const report = agent.answerValidation()!;
    const live = await agent.assessment();
    const stored = JSON.parse(JSON.stringify(recording.toRecording()));
    const saved = assessAnswer(stored);
    if (live) expect(saved.standing).toEqual(live.standing);
    const render = (report: AnswerValidationReport) =>
      explainRequestedFacts({
        report,
        content,
        authorize,
      });
    const explanations = render(report);
    expect(render(stored.snapshot.sharedState.answerValidation)).toEqual(explanations);
    expect(JSON.stringify(explanations ?? [])).not.toMatch(
      /private|timed out|three times|rain_sensor/,
    );
    return { report, content, draft, explanations, standing: saved.standing, ran };
  } finally {
    recording.stop();
    await agent.shutdown();
  }
}

describe('explainRequestedFacts at the final delivery boundary', () => {
  it('keeps the checked measurement and says the same thing for either excuse', async () => {
    const honest = await trial({ answer: { kind: 'unknown', reason: 'I did not check.' } });
    const invented = await trial();
    expect(invented.report.requestedFacts?.items[1]).toMatchObject({
      explained: true,
      status: 'unknown',
    });
    expect(invented.standing).toBe('not-sure');
    expect(invented.content).toContain(excuse);
    expect(invented.explanations).toEqual(honest.explanations);
    expect(invented.explanations).toEqual([
      {
        status: 'supported',
        valueShown: true,
        lookup: 'returned',
        checkIndex: 0,
        text: 'The reading for temperature was 72°F.',
      },
      { status: 'unknown', valueShown: false, lookup: 'no-lookup', text: 'I didn’t check rain.' },
    ]);
  });

  it('omits unrequested fields and does not assume a model proposed list is authoritative', async () => {
    expect((await trial({ rainOnly: true })).explanations).toEqual([
      { status: 'unknown', valueShown: false, lookup: 'no-lookup', text: 'I didn’t check rain.' },
    ]);
    expect((await trial({ provisional: true })).explanations).toBeUndefined();
  });

  it('marks numeric zero as shown and keeps a supported text value out of the rendering', async () => {
    const zero = await trial({ temperature: 0 });
    expect(zero.explanations?.[0]).toMatchObject({
      status: 'supported',
      valueShown: true,
      text: 'The reading for temperature was 0°F.',
    });
    const caption = await trial({
      temperature: 'private text',
      outcomes: ['returned'],
      answer: false,
    });
    expect(caption.standing).toBe('known');
    expect(caption.explanations?.[0]).toMatchObject({
      status: 'supported',
      valueShown: false,
      text: 'The check for temperature passed.',
    });
  });

  it('withholds strict gaps even if supplied the refused bytes', async () => {
    const { explanations, report, draft } = await trial({ strict: true });
    expect(explanations).toBeUndefined();
    expect(explainRequestedFacts({ report, content: draft, authorize })).toBeUndefined();
  });

  it.each([
    ['denied', 'not-run', 'The rain check didn’t run.'],
    ['failed', 'failed', 'The rain lookup failed.'],
    ['returned', 'returned', 'I received a result but couldn’t verify rain.'],
    ['empty', 'returned', 'I received a result but couldn’t verify rain.'],
  ] as const)('changes with the record for %s', async (outcome, lookup, text) => {
    const result = await trial({ outcomes: [outcome] });
    expect(result.ran).toBe(outcome === 'denied' ? 0 : 1);
    expect(result.standing).toBe('not-sure');
    expect(result.explanations?.[1]).toEqual({
      status: 'unknown',
      valueShown: false,
      lookup,
      text,
    });
  });

  it('distinguishes a declared no-match from an empty list', async () => {
    const result = await trial({ outcomes: ['empty'], noMatch: true });
    expect(result.explanations?.[1]).toMatchObject({
      status: 'unknown',
      lookup: 'no-match',
      checkIndex: 1,
      text: 'The search found no match for rain. I can’t verify it.',
    });
  });

  it.each([undefined, 'not-applicable', 'checked-fail', 'unreachable'] as const)(
    'keeps no-match out of a period the search did not verify (%s)',
    async (periodCheck) => {
      const result = await trial({
        outcomes: ['empty'],
        noMatch: true,
        period: true,
        periodCheck,
        observe: true,
      });
      expect(result.report.requestedFacts?.items[1].lookup).toBe('returned');
      expect(result.explanations?.[1].text).toBe('I couldn’t verify rain for the requested time.');
      expect(result.explanations?.[0].valueShown).toBe(true);
      const replay = structuredClone(result.report);
      Object.assign(replay.requestedFacts!.items[1], { lookup: 'no-match' });
      const reopened = explainRequestedFacts({
        report: replay,
        content: result.content,
        authorize,
      });
      expect(reopened?.[1].lookup).toBe('unavailable');
    },
  );

  it.each(['checked-fail', 'unreachable'] as const)(
    'does not describe a search as empty after a same-field scope check was %s',
    async (scopeCheck) => {
      const result = await trial({ outcomes: ['empty'], noMatch: true, scopeCheck, observe: true });
      expect(result.explanations?.[1].lookup).toBe('returned');
      expect(result.explanations?.[1].text).not.toContain('no match');
    },
  );

  it('retains a scoped no-match only with its own independent period check', async () => {
    const result = await trial({
      outcomes: ['empty'],
      noMatch: true,
      period: true,
      periodCheck: 'checked-pass',
    });
    expect(result.explanations?.[1]).toMatchObject({ lookup: 'no-match', time: 'supported' });
    for (const timeCheckIndex of [undefined, 0, 1]) {
      const replay = structuredClone(result.report);
      const item = replay.requestedFacts!.items[1];
      if (timeCheckIndex === undefined) Reflect.deleteProperty(item, 'timeCheckIndex');
      else Object.assign(item, { timeCheckIndex });
      const reopened = explainRequestedFacts({
        report: replay,
        content: result.content,
        authorize,
      });
      expect(reopened?.[1].lookup).toBe('unavailable');
    }
  });

  it('does not promote a subject check that moved into a missing time slot', async () => {
    const result = await trial({
      outcomes: ['empty'],
      noMatch: true,
      period: true,
      periodCheck: 'checked-pass',
      scopeCheck: 'checked-pass',
    });
    const report = structuredClone(result.report);
    const index = report.requestedFacts!.items[1].timeCheckIndex!;
    expect(report.checks[index].id).toBe('at-noon');
    const checks = report.checks.slice();
    checks.splice(index, 1);
    expect(checks[index].id).toBe('subject');
    expect(result.explanations?.[1].lookup).toBe('no-match');
    const replay = explainRequestedFacts({
      report: { ...report, checks },
      content: result.content,
      authorize,
    });
    expect(replay?.[1].lookup).toBe('unavailable');
  });

  it('distinguishes omission from a supported false value', async () => {
    const omitted = await trial({ outcomes: ['returned'], answer: 'omit' });
    expect(omitted.explanations?.[1]).toMatchObject({
      status: 'omitted',
      text: 'The lookup returned a result. I have no verified value for rain in this answer.',
    });
    const known = await trial({ outcomes: ['returned'], answer: false });
    expect(known.standing).toBe('known');
    expect(known.explanations?.[1]).toEqual({
      status: 'supported',
      valueShown: true,
      lookup: 'returned',
      checkIndex: 1,
      text: 'The source reported no rain.',
    });
  });

  it.each([
    { outcomes: ['failed', 'returned'], answer: false },
    { outcomes: ['returned', 'returned'], duplicate: true },
    { outcomes: ['returned'], incomplete: true },
  ] satisfies Trial[])(
    'does not pick a winner from unavailable lookup evidence %#',
    async (opts) => {
      const result = await trial(opts);
      expect(result.ran).toBe(opts.outcomes.length);
      expect(result.standing).toBe('not-sure');
      expect(result.explanations?.[1]).toEqual({
        status: 'unverified',
        valueShown: false,
        lookup: 'unavailable',
        text: 'I can’t verify whether the rain check ran.',
      });
    },
  );
});

describe('authorized scope on replay', () => {
  it('rechecks the current turn, station and interval before mentioning the result or absence', async () => {
    const { content, report } = await trial();
    const recorded = { turn: 3, station: 'S1', interval: 'noon' };
    for (const changed of [{ turn: 4 }, { station: 'S2' }, { interval: 'tomorrow' }]) {
      const current = { ...recorded, ...changed };
      const scoped =
        current.turn === recorded.turn &&
        current.station === recorded.station &&
        current.interval === recorded.interval;
      const result = explainRequestedFacts({
        content,
        report,
        authorize: (field) => ({ ...authorize(field), scoped }),
      });
      expect(result?.map((item) => item.lookup)).toEqual(['unavailable', 'unavailable']);
      expect(JSON.stringify(result)).not.toMatch(/72|didn’t check/);
    }
  });

  it('drops withheld fields including their existence, and never falls back to the original answer', async () => {
    const { content, report } = await trial();
    let allowed: string | undefined = 'tempF';
    const read = () =>
      explainRequestedFacts({
        report,
        content,
        authorize: (field) => (field === allowed ? authorize(field) : undefined),
      });
    expect(read()).toHaveLength(1);
    expect(JSON.stringify(read())).not.toContain('rain');
    allowed = undefined;
    expect(read()).toBeUndefined();
    expect(
      explainRequestedFacts({
        report,
        content,
        authorize: () => {
          throw new Error('private access failure');
        },
      }),
    ).toBeUndefined();
    expect(explainRequestedFacts({ report, content: content + ' ', authorize })).toBeUndefined();
    expect(explainRequestedFacts({ report: undefined, content, authorize })).toBeUndefined();
  });

  it('degrades a masked or redirected comparison without losing a separate authorized gap', async () => {
    const { content, report } = await trial();
    for (const key of ['id', 'path', 'disposition', 'supportSource']) {
      const copy = structuredClone(report);
      Object.assign(copy.checks[0], { [key]: '[REDACTED]' });
      const result = explainRequestedFacts({ report: copy, content, authorize });
      expect(result?.[0].status).toBe('unverified');
      expect(result?.[1].lookup).toBe('no-lookup');
    }
    const copy = structuredClone(report);
    Object.assign(copy.requestedFacts!.items[0], { checkIndex: 1 });
    expect(explainRequestedFacts({ report: copy, content, authorize })?.[0].status).toBe(
      'unverified',
    );
  });

  it('leaves a passing field open when the requested time has no comparison', async () => {
    const { explanations, standing } = await trial({
      outcomes: ['returned'],
      answer: false,
      period: true,
    });
    expect(standing).toBe('not-sure');
    expect(explanations?.[1]).toEqual({
      status: 'unverified',
      valueShown: false,
      time: 'unknown',
      lookup: 'returned',
      checkIndex: 1,
      text: 'I couldn’t verify rain for the requested time.',
    });
  });

  it('does not substitute a different answer under the same report', async () => {
    const { report, content } = await trial({ outcomes: ['returned'], answer: false });
    expect(
      explainRequestedFacts({ report, content: content!.replace('72', '75'), authorize }),
    ).toBeUndefined();
    Object.assign(report.checks[0], { id: 'another' });
    expect(explainRequestedFacts({ report, content, authorize })).toBeUndefined();
  });

  it('refuses to infer a no-lookup from erased evidence', async () => {
    const { content, report } = await trial();
    Object.assign(report.requestedFacts!.items[1], { lookup: 'REDACTED' });
    expect(explainRequestedFacts({ report, content, authorize })?.[1].lookup).toBe('unavailable');
  });

  it('does not let an accessor manufacture evidence during a read', async () => {
    const { content, report } = await trial();
    let reads = 0;
    Object.defineProperty(report.requestedFacts!.items[1], 'lookup', {
      get() {
        reads++;
        return 'failed';
      },
    });
    expect(explainRequestedFacts({ report, content, authorize })).toBeUndefined();
    expect(reads).toBe(0);
  });
});
