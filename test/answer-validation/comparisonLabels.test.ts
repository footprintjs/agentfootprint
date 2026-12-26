import { describe, expect, it, vi } from 'vitest';
import {
  Agent,
  coverage,
  defineTool,
  describedResult,
  toolFieldVerification,
  type AnswerCheck,
  type AnswerValidationOptions,
} from '../../src/index.js';
import { mock } from '../../src/providers.js';
import {
  answerDelivery,
  guardedTurn,
  type AnswerDeliveryOptions,
} from '../../src/doors/observe.js';
import { decideDelivery } from '../../src/hosting/answerDelivery/decision.js';

const question = 'Was a restart requested on cluster-7?';
const yes = 'Yes, a restart was requested on cluster-7 on Dec 3.';
const denied = 'No restart was requested on cluster-7 during the week.';
const events = [{ cluster: 'cluster-7', op: 'restart', at: 'Dec 3' }];
const truth = { cluster: 'cluster-7', restarted: true };
const right = { restarted: true };
const wrong = { restarted: false };
const mixed = { ...wrong, cluster: truth.cluster };
const warning = 'Unable to verify the full answer. Human judgment required.\n';
const strict: AnswerDeliveryOptions = {
  mode: 'strict',
  allowed: () => true,
  authorizeField: (field) =>
    field === 'restarted' ? { label: 'restart requested', scoped: true } : undefined,
};
const review: AnswerDeliveryOptions = {
  mode: 'review',
  allowed: () => true,
  reviewProse: (text) => text === yes,
};
const partial = () => coverage(events, { checked: ['log A'], notChecked: ['log B'] });
const fails = () => {
  throw new Error('log unavailable');
};

function draft(answer: unknown, lookup?: () => unknown, name = 'search') {
  const content = typeof answer === 'string' ? answer : JSON.stringify(answer);
  return Agent.create({
    model: 'offline',
    provider: mock({
      thinkingMs: 0,
      chunkDelayMs: 0,
      replies: [
        ...(lookup ? [{ toolCalls: [{ name, id: 'c1', args: {} }] }] : []),
        content,
        content,
      ],
    }),
  }).tool(
    defineTool({
      name,
      description: 'Read the selected record',
      inputSchema: { type: 'object', properties: {} },
      execute: () => lookup?.(),
    }),
  );
}

async function deliver(builder: ReturnType<typeof draft>, policy = strict) {
  const agent = builder.build();
  try {
    const reply = await answerDelivery(agent, () => agent.run(question), policy).read();
    const assessment = await agent.assessment();
    return { reply, standing: assessment?.standing, assessment, report: agent.answerValidation() };
  } finally {
    await agent.shutdown();
  }
}

describe('Prose checks and permission to review', () => {
  it.each([
    ['1. Lookup contradicts denial', denied, () => events, false],
    ['2. Lookup agrees', yes, () => events, false],
    [
      '3. Lookup concerns a different cluster',
      denied,
      () => [{ ...events[0], cluster: 'cluster-9' }],
      false,
    ],
    [
      '4. No names or numbers to check',
      'No restart was requested during the week.',
      () => events,
      true,
    ],
    ['5. Names and numbers match', yes, () => events, true],
    ['6. No lookup', denied, undefined, false],
    [
      '15. Same names and numbers in a false denial',
      'No restart was requested on cluster-7 on Dec 3.',
      () => events,
      true,
    ],
  ] as const)('%s', async (_name, text, lookup, membership) => {
    const builder = draft(text, lookup);
    if (membership) builder.namesAndNumbersFromEvidence({ posture: 'rails', minDigits: 1 });
    const { standing, reply } = await deliver(builder);
    expect(standing).toBe('not-assessed');
    expect(reply).toEqual({ kind: 'withheld' });
  });
  it('7. Unread log still takes precedence', async () => {
    expect((await deliver(draft(denied, partial))).standing).toBe('not-sure');
  });
  it('14. An authorized person receives the warning before unverified prose', async () => {
    const { standing, reply } = await deliver(
      draft(yes, () => events),
      review,
    );
    expect(reply).toEqual({ kind: 'review', text: warning + yes });
    expect(standing).toBe('not-assessed');
  });
  it.each([
    ['no lookup', undefined, review],
    ['failed lookup', fails, review],
    ['empty result', () => [], review],
    ['declared gap', partial, review],
    ['missing review grant', () => events, { mode: 'review', allowed: (): boolean => true }],
    ['denied text', () => events, { ...review, reviewProse: () => false }],
    ['strict mode', () => events, { ...review, mode: 'strict' }],
  ] as const)('withholds on %s', async (_name, lookup, policy) => {
    expect((await deliver(draft(yes, lookup), policy)).reply).toEqual({ kind: 'withheld' });
  });
  it('rechecks permission after the run', async () => {
    let open = true;
    const builder = draft(yes, () => {
      open = false;
      return events;
    });
    expect((await deliver(builder, { ...review, allowed: () => open })).reply).toEqual({
      kind: 'withheld',
    });
    expect(open).toBe(false);
  });
  it('rechecks authorization of the settled text', async () => {
    const check = vi.fn(() => false).mockReturnValueOnce(true);
    expect(
      (
        await deliver(
          draft(yes, () => events),
          { ...review, reviewProse: check },
        )
      ).reply,
    ).toEqual({ kind: 'withheld' });
    expect(check).toHaveBeenCalledTimes(2);
  });
  it('blocks a protected record even when a check ran and nothing fired', async () => {
    const { assessment } = await deliver(draft(yes, () => events));
    expect(assessment).toBeDefined();
    expect(
      decideDelivery(yes, { ...assessment!, keptOut: ['history'] }, undefined, review),
    ).toEqual({ kind: 'withheld' });
  });
});

type Basis = NonNullable<AnswerCheck['comparedWith']>;
const support = { call: 'c1', shows: 'support' } as const;
function row(path: string, pass: boolean, basis?: Basis): AnswerCheck {
  return {
    id: 'check' + path,
    path,
    disposition: pass ? 'checked-pass' : 'checked-fail',
    ...(basis && { comparedWith: basis }),
  };
}
type Answer = {
  restarted?: boolean;
  cluster?: string;
  restart?: { found: boolean; reason?: string };
};
type Check = (answer: Answer) => AnswerCheck[];
const shape: Check = () => [{ id: 'object', disposition: 'checked-pass' }];
const typeOnly: Check = (a) => [row('/restarted', typeof a.restarted === 'boolean')];
const exact: Check = (a) => [row('/restarted', a.restarted === truth.restarted, support)];
const cluster: Check = (a) => [row('/cluster', a.cluster === truth.cluster, support)];
const required = { requiredPaths: ['/restarted'] };
function app(answer: Answer, check: Check, options: Partial<AnswerValidationOptions> = {}) {
  const builder = draft(answer, () => truth).outputSchema({ parse: (v) => v });
  if (options.requestedFacts)
    builder.claims({ restarted: { entity: truth.cluster, field: 'restarted' } });
  return builder.answerValidation({
    id: 'app',
    version: '1',
    mode: 'enforce',
    validate: (v) => ({ checks: check(v as Answer) }),
    ...options,
  });
}
function field(answer: Answer, key: 'cluster' | 'restarted', check: Check) {
  const setup = toolFieldVerification({
    task: 'restarts',
    revision: 'r1',
    source: { mode: 'tool', name: 'search' },
    projection: 'served',
    fields: [{ key, kind: key === 'cluster' ? 'text' : 'boolean', from: 'reading' }],
    allowed: (id) => id === undefined || id === 'c1',
    read: (occurrence) => ({ occurrence, revision: 'r1', values: {} }),
  });
  return draft(answer, () => truth)
    .outputSchema({ parse: (v) => v })
    .answerVerification({
      ...setup,
      base: {
        id: 'base',
        version: '1',
        mode: 'enforce',
        validate: (v) => ({ checks: check(v as Answer) }),
      },
    });
}
const withheld = { kind: 'withheld' };
const verified = { kind: 'verified', text: 'restart requested true' };
describe('A typed answer needs a comparison for each value', () => {
  it.each([
    ['8. Shape only, enforced', () => app(wrong, shape), 'not-assessed', withheld],
    [
      '9. Shape only, observed',
      () => app(wrong, shape, { mode: 'observe' }),
      'not-assessed',
      withheld,
    ],
    ['10. Application comparison', () => app(right, exact), 'known', verified],
    [
      '11. Nested leaf',
      () =>
        app({ restart: { found: true } }, (a) => [
          row('/restart/found', a.restart?.found === true, support),
        ]),
      'known',
      withheld,
    ],
    [
      '12. Application comparison observed',
      () => app(right, exact, { mode: 'observe' }),
      'consistent',
      withheld,
    ],
    ['13. Served field', () => field(right, 'restarted', shape), 'known', verified],
    ['16. Type at a real path', () => app(wrong, typeOnly), 'not-assessed', withheld],
    ['19. Wrong path', () => app(wrong, () => [row('/missing', true)]), 'not-assessed', withheld],
    ['20. Only the cluster checked', () => app(mixed, cluster), 'not-assessed', withheld],
    [
      '21. Requested restart omitted from checks',
      () =>
        app(mixed, cluster, {
          agentChecks: ['claims'],
          requestedFacts: {
            requestId: 'r1',
            source: 'app',
            items: [
              { field: 'restarted', origin: 'app', checkId: 'check/restarted', tool: 'search' },
            ],
          },
        }),
      'not-sure',
      withheld,
    ],
    [
      '22. Served cluster beside a type check',
      () => field(mixed, 'cluster', typeOnly),
      'not-assessed',
      withheld,
    ],
    ['24. Required comparison named', () => app(right, exact, required), 'known', verified],
    [
      '25. Comparison without evidence',
      () => app(right, (a) => [row('/restarted', a.restarted === truth.restarted)]),
      'not-assessed',
      withheld,
    ],
    [
      '26. No disagreement',
      () =>
        app(right, (a) => [
          row('/restarted', a.restarted === truth.restarted, {
            call: 'c1',
            shows: 'no-disagreement',
          }),
        ]),
      'consistent',
      withheld,
    ],
  ] as const)('%s', async (_name, build, standing, reply) => {
    const result = await deliver(build());
    expect(result.standing).toBe(standing);
    expect(result.reply).toEqual(reply);
    expect(result.report?.checked).toBeGreaterThan(0);
  });
  it('saves both the compared and the omitted paths without the field values', async () => {
    const { report } = await deliver(app(mixed, cluster));
    expect(report?.comparisons).toMatchObject({ subject: 'draft', truncated: false });
    expect(report?.comparisons?.paths).toEqual([
      { positions: [0], unchecked: true },
      { checkIndex: 0 },
    ]);
    expect(report?.checks[0].comparison).toEqual({ basis: 'call', shows: 'support' });
    expect(report?.checks[0]).not.toHaveProperty('comparedWith');
    expect(JSON.stringify(report?.comparisons)).not.toContain(truth.cluster);
  });
  it('17. Review gives a warning without the unsupported value', async () => {
    const { reply, standing } = await deliver(app(wrong, typeOnly), { ...strict, mode: 'review' });
    expect(reply).toEqual({ kind: 'review', text: expect.stringContaining(warning) });
    expect(JSON.stringify(reply)).not.toContain('false');
    expect(standing).toBe('not-assessed');
  });
  it.each([
    [
      '18. A type check cannot satisfy a required path',
      () => app(wrong, typeOnly, required),
      'unverified',
    ],
    ['23. Comparison contradicts the answer', () => app(wrong, exact), 'failed'],
    [
      '27. Call never ran',
      () => app(right, () => [row('/restarted', true, { call: 'missing', shows: 'support' })]),
      'unverified',
    ],
  ] as const)('%s', async (_name, build, status) => {
    const { reply, report } = await deliver(build());
    expect(reply).toEqual(withheld);
    expect(report?.status).toBe(status);
  });
  it.each(['/restart', '/restart/found'])(
    'comparing found alone at %s cannot cover the invented reason',
    async (path) => {
      const answer = { restart: { found: true, reason: 'Power cut' } };
      const { reply, standing } = await deliver(
        app(answer, (a) => [row(path, a.restart?.found === true, support)]),
      );
      expect({ reply, standing }).toEqual({ reply: withheld, standing: 'not-assessed' });
    },
  );
  it('an explicit whole-object comparison covers descendants', async () => {
    const record = { found: true, reason: 'Power cut' };
    const result = await deliver(
      app({ restart: record }, (a) => [
        row('/restart', a.restart?.found === record.found && a.restart?.reason === record.reason, {
          record: 'audit',
          shows: 'support',
          whole: true,
        }),
      ]),
    );
    expect(result.standing).toBe('known');
  });
});

async function wind(mode: 'strict' | 'review', askRain = false, compare = true) {
  const answer = compare ? { wind: 0, note: 'Rain sensor failed.' } : { wind: 99 };
  let agent: Agent | undefined;
  const handle = guardedTurn(askRain ? 'Show wind and rain.' : 'Show wind.', {
    mode,
    allowed: () => true,
    allowSurface: () => true,
    catalog: {
      requestId: 'r1',
      frames: [{ prefix: 'Show ', suffix: '.' }],
      fields: [
        { names: ['wind'], fact: { field: 'wind', tool: 'anemometer', checkId: 'speed' } },
        { names: ['rain'], fact: { field: 'rain', tool: 'rain_sensor', checkId: 'rain' } },
      ],
    },
    create() {
      const builder = draft(
        answer,
        () =>
          compare
            ? describedResult({
                facts: [{ entity: 'station', wind: 0 }],
                provenance: { source: 'anemometer', measuredAt: '2026-12-18T12:00:00Z' },
              })
            : { wind: 0 },
        'anemometer',
      )
        .outputSchema({ parse: (v) => v })
        .claims({
          wind: { entity: 'station', field: 'wind' },
          rain: { entity: 'station', field: 'rain' },
        });
      const build = builder.build.bind(builder);
      vi.spyOn(builder, 'build').mockImplementation(() => (agent = build()));
      return builder;
    },
    validation: {
      id: 'weather',
      version: '1',
      validate(v) {
        const value = (v as { wind: number }).wind;
        return {
          checks: [
            {
              ...row(
                '/wind',
                compare ? value === 0 : typeof value === 'number',
                compare ? support : undefined,
              ),
              id: 'speed',
            },
          ],
        };
      },
    },
    authorizeField: (field) =>
      field === 'wind'
        ? { label: 'wind speed', unit: ' km/h', scoped: true }
        : { label: 'rain', scoped: true },
  });
  const reply = await handle.read();
  return { reply, standing: (await agent?.assessment())?.standing };
}
const reading = 'The reading for wind speed was 0 km/h.';
describe('Code-written sentences are judged separately from the draft', () => {
  it('28. Delivers only the checked reading, leaving the invented note unassessed', async () => {
    expect(await wind('strict')).toEqual({
      reply: { kind: 'verified', text: reading },
      standing: 'not-assessed',
    });
  });
  it('29. Strict delivery withholds a partial answer', async () => {
    expect(await wind('strict', true)).toEqual({ reply: withheld, standing: 'not-sure' });
  });
  it('29. Review includes the missing fact and the warning', async () => {
    expect(await wind('review', true)).toEqual({
      reply: { kind: 'review', text: warning + reading + ' I didn’t check rain.' },
      standing: 'not-sure',
    });
  });
  it('30. A type check cannot expose 99 even in review', async () => {
    const { reply } = await wind('review', false, false);
    expect(reply).toEqual({ kind: 'review', text: expect.stringContaining(warning) });
    expect(JSON.stringify(reply)).not.toContain('99');
    expect((await wind('strict', false, false)).reply).toEqual(withheld);
  });
});
