import { describe, expect, it } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  coverage,
  defineTool,
  toolFieldVerification,
  type ToolFieldVerificationOptions,
  type ToolSearch,
  type CoverageDeclaration,
  type DeclaredPeriod,
} from '../../../src/index.js';
import { mock } from '../../../src/providers.js';
import { assessAnswer, recordRun } from '../../../src/observe.js';
import { answerDelivery } from '../../../src/doors/observe.js';
import { explainRequestedFacts } from '../../../src/answer-validation/explanation/index.js';

type Args = Record<string, unknown>;
type Body = Record<string, boolean | number | string>;
type Fields = ToolFieldVerificationOptions['fields'];
const A = { log: ['A'], cluster: 'cluster-7', week: '2026-W51' };
const both = { ...A, log: ['A', 'B'] };
const places = both.log;
const source = { mode: 'tool', name: 'audit' } as const;
const authority = {
  task: 'requests',
  revision: 'r1',
  source,
  allowed: (id?: string) => id === undefined || id === 'one',
  read: (occurrence: string) => ({ occurrence, revision: 'r1', values: {} }),
};
const search: ToolSearch = {
  source: { what: 'the audit logs', said: ['the audit logs'] },
  subject: { what: 'restart requests', said: ['restart', 'restarts'] },
  arguments: [
    { name: 'log', role: 'population' },
    { name: 'cluster', role: 'filter' },
    { name: 'week', role: 'filter' },
    { name: 'user', role: 'filter', whenOmitted: { any: true } },
  ],
  complete: 'within-arguments',
};

type Case = {
  body: Body;
  served: boolean;
  asked?: Args | string[];
  calls?: Args[];
  declared?: ToolSearch;
  gap?: string;
  listed?: CoverageDeclaration & { period?: DeclaredPeriod };
  cut?: boolean;
  observe?: boolean;
  delivery?: 'strict' | 'review';
  fields?: Fields;
  target?: ToolFieldVerificationOptions['target'];
  redact?: boolean;
  unrelated?: boolean;
  stale?: boolean;
};

function requirements(body: Body, asked: Args | string[]): Fields {
  return Object.entries(body).map(([key, value]) =>
    typeof value === 'boolean'
      ? { key, kind: 'boolean', from: 'search', asked, nothingFound: false }
      : { key, kind: 'count', from: 'search', asked, nothingFound: 0 },
  );
}

async function verify(o: Case) {
  const { body, served, delivery, declared } = o;
  const fields = o.fields ?? requirements(body, o.asked ?? places);
  const plan = toolFieldVerification({
    ...authority,
    fields,
    ...(served && { projection: 'served' as const }),
    ...(o.target && { target: o.target }),
    read: (occurrence) => ({
      occurrence,
      revision: o.stale ? 'old' : 'r1',
      values: served ? {} : body,
    }),
  });
  const tools = (o.calls ?? [{}]).map((args, i) => ({
    name: 'audit',
    id: i ? 'two' : 'one',
    args,
  }));
  const properties =
    declared?.arguments.map(({ name }) => [
      name,
      name === 'log'
        ? { type: 'array', items: { type: 'string' } }
        : { type: name === 'page' ? 'number' : 'string' },
    ]) ?? [];
  const builder = Agent.create({
    model: 'offline',
    ...(o.redact && { redact: { keys: ['coverageDeclared'] } }),
    provider: mock({
      thinkingMs: 0,
      chunkDelayMs: 0,
      replies: [
        {
          toolCalls: [...tools, ...(o.unrelated ? [{ name: 'other', id: 'else', args: {} }] : [])],
        },
        { content: JSON.stringify(body) },
      ],
    }),
  }).tool(
    defineTool({
      name: 'audit',
      description: 'Read the audit logs',
      inputSchema: { type: 'object', properties: Object.fromEntries(properties) },
      ...(declared && { search: declared }),
      execute: () =>
        declared
          ? coverage(body, { checked: 'declared', ...(o.gap && { notChecked: [o.gap] }) })
          : o.listed
          ? coverage(body, o.listed)
          : o.cut
          ? { ...body, truncated: true }
          : body,
    }),
  );
  if (o.unrelated)
    builder.tool(
      defineTool({
        name: 'other',
        description: 'Independent record',
        inputSchema: { type: 'object', properties: {} },
        execute: () => coverage({ done: true }, { checked: ['C'], notChecked: ['D'] }),
      }),
    );
  const typed = builder.outputSchema({ parse: (value) => value });
  if (delivery)
    typed.claims({
      restarted: { entity: 'cluster-7', field: 'restarted' },
      restarts: { entity: 'cluster-7', field: 'restarts' },
    });
  const agent = typed
    .answerVerification({
      ...plan,
      base: {
        id: 'shape',
        version: '1',
        mode: o.observe ? 'observe' : 'enforce',
        validate: () => ({ checks: [{ id: 'object', disposition: 'checked-pass' }] }),
        ...(delivery && {
          agentChecks: ['claims'] as const,
          requestedFacts: {
            requestId: 'week',
            source: 'app' as const,
            items: fields.map(({ key, kind }) => ({
              field: key,
              origin: 'app' as const,
              tool: 'audit',
              checkId: key + ':' + (served ? 'served-' : 'tool-') + kind + '@1',
            })),
          },
        }),
      },
    })
    .answerLayer()
    .build();
  const recorder = recordRun(agent);
  const invoke = () => agent.run('Was a restart requested? How many across A and B?');
  try {
    let delivered = false;
    const reply = delivery
      ? await answerDelivery(agent, invoke, {
          mode: delivery,
          allowed: () => true,
          authorizeField: (field) => ({
            label: field === 'restarted' ? 'a restart' : 'the total',
            scoped: true,
          }),
        }).read()
      : undefined;
    if (!delivery) {
      try {
        await invoke();
        delivered = true;
      } catch (error) {
        expect(error).toBeInstanceOf(AnswerValidationError);
      }
    }
    const report = agent.answerValidation()!;
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    const assessment = assessAnswer(saved);
    if (!o.redact && delivered)
      expect(assessment.standing).toBe((await agent.assessment())?.standing);
    return { report, assessment, saved, delivered, reply };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

const cases: [string, Args, Args[], boolean[], ToolSearch?][] = [
  ['same', A, [A], [true, true, true, true]],
  ['fewer logs', both, [A], [false, false, true, false]],
  ['one user', A, [{ ...A, user: 'alice' }], [false, false, true, false]],
  ['more logs', A, [both], [true, true, false, false]],
  ['different week', A, [{ ...A, week: '2026-W50' }], [false, false, false, false]],
  ['different cluster', A, [{ ...A, cluster: 'cluster-9' }], [false, false, false, false]],
  [
    'different event',
    { ...A, event: 'restart' },
    [{ ...A, event: 'shutdown' }],
    [false, false, false, false],
    { ...search, arguments: [...search.arguments, { name: 'event', role: 'filter' }] },
  ],
  ['unsent week', A, [{ log: ['A'], cluster: 'cluster-7' }], [false, false, false, false]],
  [
    'one page',
    A,
    [{ ...A, page: 1 }],
    [false, false, true, false],
    { ...search, arguments: [...search.arguments, { name: 'page', role: 'page' }] },
  ],
  ['two calls', both, [A, { ...A, log: ['B'] }], [false, false, false, false]],
  [
    'unknown omitted default',
    { log: ['A'], cluster: 'cluster-7' },
    [A],
    [false, false, false, false],
  ],
];
const words: [string, CoverageDeclaration | undefined, boolean[]][] = [
  ['no coverage', undefined, [false, false, false, false]],
  ['truncated flag', undefined, [false, false, false, false]],
  ['both', { checked: places }, [true, true, true, true]],
  ['only A', { checked: ['A'] }, [false, false, true, false]],
  ['gap B', { checked: ['A'], notChecked: ['B'] }, [false, false, true, false]],
  ['none read', { checked: [], notChecked: places }, [false, false, false, false]],
  ['contradictory', { checked: ['A'], notChecked: places }, [false, false, false, false]],
  ['exact spelling', { checked: ['a'] }, [false, false, false, false]],
  ['overlap', { checked: ['A', 'C'] }, [false, false, false, false]],
  ['superset', { checked: ['B', 'C', 'A'] }, [true, true, false, false]],
];
const answers: Body[] = [
  { restarted: false },
  { restarts: 0 },
  { restarted: true },
  { restarts: 3 },
];
async function cell(o: Case, expected: boolean) {
  const { report, assessment, delivered } = await verify(o);
  expect(report.checks.find((row) => row.path)?.disposition).toBe(
    expected ? 'checked-pass' : 'unreachable',
  );
  expect(delivered).toBe(expected);
  expect(assessment?.standing).toBe(expected ? 'known' : 'not-sure');
}
describe.each([false, true])('search results, served=%s', (served) => {
  for (const [i, body] of answers.entries()) {
    describe(JSON.stringify(body), () => {
      it.each(cases)('declared %s', async (_, asked, calls, supported, declared = search) => {
        await cell({ body, served, asked, calls, declared }, supported[i]);
      });
      it.each(words)('listed %s', async (name, listed, supported) => {
        await cell({ body, served, listed, cut: name === 'truncated flag' }, supported[i]);
      });
    });
  }
  const listed = { checked: ['A'], notChecked: ['B', 'unapproved'] };
  it.each(['strict', 'review'] as const)(
    'keeps the total unresolved in %s delivery',
    async (delivery) => {
      const { report, assessment, reply } = await verify({
        body: { restarted: true, restarts: 3 },
        served,
        listed,
        delivery,
        observe: true,
      });
      expect(report.requestedFacts?.items.map((i) => i.status)).toEqual([
        'supported',
        'unverified',
      ]);
      expect(report.checks[2]).toMatchObject({
        path: '/restarts',
        disposition: 'unreachable',
        reason: 'search-incomplete',
      });
      expect(assessment?.standing).toBe('not-sure');
      expect(assessment?.reasons.map((r) => r.reason)).toContain('coverage-gap');
      expect(JSON.stringify(report)).not.toContain('unapproved');
      expect(JSON.stringify(assessment?.reasons)).not.toContain('unapproved');
      if (delivery === 'strict') expect(reply).toEqual({ kind: 'withheld' });
      else {
        expect(reply?.kind).toBe('review');
        expect(reply && 'text' in reply && reply.text).toBe(
          'Unable to verify the full answer. Human judgment required.\nThe source reported a restart. I couldn’t verify the total. Missing coverage for B.',
        );
      }
    },
  );
  it('keeps the withheld total out of either display mode under enforcement', async () => {
    const { report, reply } = await verify({
      body: { restarted: true, restarts: 3 },
      served,
      listed,
      delivery: 'review',
    });
    expect(report.requestedFacts?.items.map((i) => i.status)).toEqual(['supported', 'unverified']);
    expect(reply).toEqual({ kind: 'withheld' });
  });
  it('refuses a coverage row deleted after an exact result', async () => {
    const { saved } = await verify({ body: { restarts: 3 }, served, listed: { checked: places } });
    expect(assessAnswer(saved).standing).toBe('known');
    const detached = structuredClone(saved);
    delete detached.snapshot.sharedState.answerValidation.searchCoverage;
    expect(assessAnswer(detached).standing).toBe('not-sure');
    saved.snapshot.sharedState.coverageDeclared = [];
    expect(assessAnswer(saved).standing).toBe('not-sure');
  });
  it('does not suppress another call’s gap', async () => {
    const { assessment, report } = await verify({
      body: { restarted: true },
      served,
      listed,
      unrelated: true,
    });
    expect(report.status).toBe('passed');
    expect(assessment?.standing).toBe('not-sure');
    expect(assessment?.reasons.find((r) => r.reason === 'coverage-gap')?.witness).toHaveLength(1);
  });
  it.each([true, false])('honors an inverted absence sentinel %s', async (allClear) => {
    await cell(
      {
        served,
        body: { allClear },
        listed,
        fields: [
          { key: 'allClear', kind: 'boolean', from: 'search', asked: places, nothingFound: true },
        ],
      },
      !allClear,
    );
  });
  it('does not disclose extra tool words after an expired grant', async () => {
    const { report, assessment } = await verify({
      served,
      listed,
      stale: true,
      body: { restarted: true },
    });
    expect(report.status).toBe('unverified');
    expect(JSON.stringify(assessment.reasons)).not.toContain('unapproved');
  });
  it('refuses an edited place before rendering review', async () => {
    const body = { restarted: true, restarts: 3 };
    const { report } = await verify({ served, listed, body, delivery: 'review', observe: true });
    const input = {
      content: JSON.stringify(body),
      authorize: (field: string) => ({ label: field, scoped: true }),
    };
    const reopened = JSON.parse(JSON.stringify(report));
    expect(explainRequestedFacts({ ...input, report: reopened })?.[1].text).toContain(
      'Missing coverage for B',
    );
    reopened.searchCoverage.fields[1].missing = ['unapproved'];
    expect(explainRequestedFacts({ ...input, report: reopened })).toBeUndefined();
  });
  it('observes an unresolved negative', async () => {
    const { assessment, report, delivered } = await verify({
      body: { restarted: false },
      served,
      listed,
      observe: true,
    });
    expect(delivered).toBe(true);
    expect(report.status).toBe('unverified');
    expect(assessment?.standing).toBe('not-sure');
  });
  it('retains direct measurements without search metadata', async () => {
    await cell(
      {
        served,
        body: { flooded: false },
        fields: [{ key: 'flooded', kind: 'boolean', from: 'reading' }],
      },
      true,
    );
  });
});
it.each([
  ['S7', true, true],
  ['S9', true, false],
  ['S9', false, true],
] as const)('direct reading %s, target %s', async (sensor, set, expected) => {
  const { delivered } = await verify({
    served: true,
    body: { flooded: false, sensor },
    fields: [
      { key: 'flooded', kind: 'boolean', from: 'reading' },
      { key: 'sensor', kind: 'text' },
    ],
    ...(set && { target: { field: 'sensor', argument: 'sensor', value: 'S7' } }),
    calls: [{ sensor }],
  });
  expect(delivered).toBe(expected);
});
it.each(['boolean', 'count'] as const)('requires an explicit source for %s', (kind) => {
  expect(() =>
    toolFieldVerification({
      ...authority,
      fields: [{ key: 'criticalField', kind }] as unknown as Fields,
    }),
  ).toThrow(/criticalField/);
});
describe.each([false, true])('binding coverage, served=%s', (served) => {
  const body = { restarted: false };
  it.each([
    { ...search, gaps: [{ what: 'cold storage', why: 'offline', bears: 'source' as const }] },
    { ...search, complete: undefined },
  ])('requires explicit completeness and no blind spots', async (declared) => {
    await cell({ body, served, asked: A, calls: [A], declared }, false);
  });
  it('does not infer completeness from a free text search', async () => {
    await cell(
      {
        body,
        served,
        asked: A,
        calls: [A],
        declared: {
          ...search,
          arguments: search.arguments.map((a) => (a.name === 'week' ? { ...a, role: 'query' } : a)),
        },
      },
      false,
    );
  });
  it('rejects an asked argument not declared by the tool', async () => {
    await cell(
      { body, served, asked: { ...A, area: 'secret' }, calls: [A], declared: search },
      false,
    );
  });
  it('uses a declared default for an omitted requested argument', async () => {
    await cell(
      {
        body,
        served,
        asked: { log: ['A'], cluster: 'cluster-7' },
        calls: [A],
        declared: {
          ...search,
          arguments: search.arguments.map((a) =>
            a.name === 'week' ? { ...a, whenOmitted: A.week } : a,
          ),
        },
      },
      true,
    );
  });
  it('does not grant support using redacted coverage', async () => {
    const { delivered } = await verify({
      body,
      served,
      asked: A,
      calls: [A],
      declared: search,
      redact: true,
    });
    expect(delivered).toBe(false);
  });
  it('binds a positive exception to the original coverage and comparison', async () => {
    const { saved } = await verify({
      body: { restarted: true },
      served,
      listed: { checked: ['A'], notChecked: ['B'] },
    });
    expect(assessAnswer(saved).standing).toBe('known');
    const moved = structuredClone(saved);
    moved.snapshot.sharedState.coverageDeclared[0].checked[0].what = 'C';
    expect(assessAnswer(moved).standing).toBe('not-sure');
    const changed = structuredClone(saved);
    changed.snapshot.sharedState.answerValidation.checks[1].reason = 'bad';
    expect(assessAnswer(changed).standing).toBe('not-sure');
  });
});
it.each([
  { key: 'x', kind: 'boolean', from: 'search' },
  { key: 'x', kind: 'boolean', from: 'search', asked: [] },
  { key: 'x', kind: 'boolean', from: 'search', asked: ['A', 'A'] },
  { key: 'x', kind: 'boolean', from: 'search', asked: ['A\nB'] },
  { key: 'x', kind: 'boolean', from: 'search', asked: places, nothingFound: 'no' },
  { key: 'x', kind: 'count', from: 'reading', asked: places },
  { key: 'x', kind: 'boolean', from: 'model' },
])('refuses a malformed field plan %j', (field) => {
  expect(() => toolFieldVerification({ ...authority, fields: [field] as Fields })).toThrow();
});

it('runs the published example with independent support and total checks', async () => {
  const { run } = await import('../../../examples/features/140-tool-field-verification.js');
  const result = JSON.parse(await run('search'));
  expect(result.checks).toMatchObject([
    { disposition: 'checked-pass', path: '/restarted' },
    { disposition: 'unreachable', path: '/total', reason: 'search-incomplete' },
  ]);
});
describe.each([false, true])('other search values, served=%s', (served) => {
  it.each([
    { key: 'description', kind: 'text', nothingFound: 'none' },
    { key: 'depth', kind: 'measurement', nothingFound: -1 },
  ] as const)('accepts a declared $kind sentinel only on a complete search', async (field) => {
    const fields: Fields = [{ ...field, from: 'search', asked: ['A'] }];
    const body = { [field.key]: field.nothingFound };
    await cell({ body, fields, served, listed: { checked: places } }, true);
    await cell({ body, fields, served, listed: { checked: ['A'], notChecked: ['C'] } }, false);
    await cell(
      {
        body: { [field.key]: field.kind === 'text' ? 'one' : 9 },
        fields,
        served,
        listed: { checked: places },
      },
      false,
    );
  });
  it('preserves a direct reading while withholding an unsupported absence', async () => {
    const { report, delivered } = await verify({
      body: { flooded: false, restarted: false },
      served,
      fields: [
        { key: 'flooded', kind: 'boolean', from: 'reading' },
        { key: 'restarted', kind: 'boolean', from: 'search', asked: places },
      ],
    });
    expect(report.checks.slice(1)).toMatchObject([
      { disposition: 'checked-pass', path: '/flooded' },
      { disposition: 'unreachable', path: '/restarted', reason: 'search-unrecorded' },
    ]);
    expect(delivered).toBe(false);
  });
});

describe.each([false, true])('scope edge, served=%s', (served) => {
  const queried = { from: '2026-09-26T09:00:00Z', to: '2026-09-26T10:00:00Z' };
  it.each([
    [{ from: '2026-09-26T08:00:00Z', to: '2026-09-26T08:30:00Z' }, false],
    [{ from: '2026-09-26T09:15:00Z', to: '2026-09-26T10:00:00Z' }, false],
    ['unknown', false],
    [queried, true],
  ] as const)(
    'needs the complete period for totals and absence, held %j',
    async (held, expected) => {
      const results: Body[] = [{ restarted: false }, { restarts: 3 }];
      for (const body of results)
        await cell(
          { served, body, listed: { checked: places, period: { queried, held } } },
          expected,
        );
    },
  );
  it('keeps unapproved names out of failed multi-call checks', async () => {
    const { delivered, assessment } = await verify({
      body: { restarted: true },
      listed: { checked: ['A'], notChecked: ['B', 'private-rogue'] },
      calls: [{}, {}],
      served,
    });
    expect(delivered).toBe(false);
    expect(JSON.stringify(assessment.reasons)).not.toContain('private-rogue');
  });
  const all = { cluster: A.cluster, week: A.week };
  const declared: ToolSearch = {
    ...search,
    arguments: search.arguments.map((a) =>
      a.name === 'log' ? { ...a, whenOmitted: { any: true } } : a,
    ),
  };
  it.each([
    [all, A, true],
    [A, all, false],
    [all, both, true],
    [both, all, false],
  ] as const)('compares wildcard %j to %j', async (asked, actual, restarted) => {
    await cell({ body: { restarted }, served, asked, calls: [actual], declared }, true);
    await cell(
      { body: { restarted: !restarted }, served, asked, calls: [actual], declared },
      false,
    );
    await cell({ body: { restarts: 3 }, served, asked, calls: [actual], declared }, false);
  });
  it.each(['A', 'log: A', 'log: B'])(
    'rejects an explicitly disowned checked population %s',
    async (gap) => {
      await cell(
        { served, body: { restarted: true }, asked: both, calls: [A], declared: search, gap },
        gap === 'log: B',
      );
    },
  );
});
