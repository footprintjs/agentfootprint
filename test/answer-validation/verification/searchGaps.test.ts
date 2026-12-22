import { describe, expect, it } from 'vitest';
import { describedResult, type ToolSearch } from '../../../src/index.js';
import { assessAnswer } from '../../../src/observe.js';
import { A, both, search, verify } from './searchFixture.js';

const detail = 'private coverage note';
const ambiguous = [
  // Nobody asked about B, and the library cannot tell another log from another name of A.
  'log: B',
  'log: a',
  'audit logs',
  'last week',
  'the archive',
  'log retention',
  'log: A, the last hour',
  'log: last hour of A',
  'log: B and A',
  'log: B, log: A',
  'log: all logs including A',
  'log: B, plus the last hour of log: A',
  'log: A and B',
  'log: B and A, last hour',
  'log: A, last hour',
  'log: A/B',
  'log: ?',
  'log: any',
  'log: all',
  'log: ANY',
];

const [place, ...others] = search.arguments;
const every = {
  ...search,
  arguments: [{ ...place, whenOmitted: { any: true as const } }, ...others],
};
const { log: _, ...anywhere } = A;

for (const served of [false, true]) {
  for (const channel of ['notChecked', 'cannotCover'] as const) {
    describe(`declared coverage, served=${served} and ${channel}`, () => {
      const lookup = (what: string, asked = A, called = A) => ({
        served,
        declared: search,
        asked,
        calls: [called],
        exclusions: { [channel]: [{ what, why: detail }] },
        body: { restarted: true },
      });

      it.each([
        'log A',
        'log:  A',
        'log:A',
        'log : A',
        'week 2026-W51',
        '2026-W51',
        'cluster-7',
        'cluster cluster-7',
        'restarts',
      ])('withholds a disowned scope written as %s', async (what) => {
        const { delivered, report, assessment } = await verify(lookup(what));
        expect(delivered).toBe(false);
        expect(report.checks[1]).toMatchObject({
          disposition: 'unreachable',
          reason: 'search-other',
        });
        expect(assessment.standing).toBe('not-sure');
      });

      it.each(ambiguous)('preserves an unplaced gap for %s', async (what) => {
        const { delivered, report, saved, assessment } = await verify(lookup(what));
        expect(delivered).toBe(true);
        expect(report.checks[1].disposition).toBe('checked-pass');
        expect(assessment.standing).toBe('not-sure');
        expect(assessment.reasons.some((r) => r.reason === 'coverage-gap')).toBe(true);
        expect(JSON.stringify([report, assessment.reasons])).not.toContain(detail);
        expect(JSON.stringify(report)).not.toContain(what);
        const proof = saved.snapshot.sharedState.answerValidation.searchCoverage;
        expect(proof.fields[0].unplaced).toBe(true);
        delete proof.fields[0].unplaced;
        expect(assessAnswer(saved).standing).toBe('not-sure');
      });

      it.each(['B', 'log: B'])(
        'keeps a requested missing place %s separate from the match',
        async (what) => {
          const { delivered, assessment } = await verify(lookup(what, both));
          expect(delivered).toBe(true);
          expect(assessment.standing).toBe('not-sure');
        },
      );

      it.each(['log: a', 'log: B', 'a'])(
        'keeps the doubt when a search of every place skipped %s',
        async (what) => {
          for (const called of [anywhere, A]) {
            const query = { ...lookup(what, anywhere, called), declared: every };
            const { delivered, assessment } = await verify(query);
            expect(delivered).toBe(true);
            expect(assessment.standing).toBe('not-sure');
            const complete = await verify({ ...query, exclusions: undefined });
            expect(complete.assessment.standing).toBe('known');
          }
        },
      );

      it.each(['log: any', 'log:any', 'any'])(
        'withholds a match when a search of every place skipped %s',
        async (what) => {
          const query = { ...lookup(what, anywhere, anywhere), declared: every };
          const limited = { ...every, gaps: [{ what, why: detail, bears: 'population' as const }] };
          for (const q of [query, { ...query, exclusions: undefined, declared: limited }])
            expect((await verify(q)).delivered).toBe(false);
        },
      );

      it('keeps a match only while at least one requested place remains', async () => {
        const query = lookup('log: B', both, both);
        const { delivered, assessment, saved } = await verify(query);
        expect(delivered).toBe(true);
        expect(assessment.standing).toBe('not-sure');
        saved.snapshot.sharedState.coverageDeclared[0][channel].push({ what: 'A' });
        expect(assessAnswer(saved).standing).toBe('not-sure');
        for (const body of [{ restarted: false }, { restarts: 0 }, { restarts: 3 }]) {
          const result = await verify({ ...query, body });
          expect(result.delivered).toBe(false);
          expect(result.report.checks[1].reason).toBe('search-incomplete');
        }
        for (const other of ['A', 'week: 2026-W51', 'the audit logs']) {
          const r = await verify({ ...query, exclusions: { [channel]: ['log: B', other] } });
          expect(r.delivered).toBe(false);
        }
      });
    });
  }
}

for (const served of [false, true]) {
  for (const channel of ['notChecked', 'cannotCover'] as const) {
    it.each(['log: ORDERS', 'log: orders', 'log orders', 'orders', 'log:  orders'])(
      'compares the skipped place %s by the search name rule',
      async (what) => {
        const { delivered, assessment } = await verify({
          served,
          declared: search,
          asked: { ...A, log: ['orders'] },
          calls: [{ ...A, log: ['Orders'] }],
          exclusions: { [channel]: [{ what, why: detail }] },
          body: { restarted: true },
        });
        expect(delivered).toBe(false);
        expect(assessment.standing).toBe('not-sure');
      },
    );
  }
}

it('does not turn a second spelling of one place into a surviving place', async () => {
  const names = { ...A, log: ['Boston', 'boston'] };
  const result = await verify({
    served: true,
    declared: search,
    asked: names,
    calls: [names],
    gap: 'log: BOSTON',
    body: { restarted: true },
  });
  expect(result.delivered).toBe(false);
  expect(result.assessment.standing).toBe('not-sure');
});

it.each(['orders', 'log orders', 'log:  orders'])(
  'retains a match in a different place beside %s',
  async (gap) => {
    const places = { ...A, log: ['Orders', 'Returns'] };
    const r = await verify({
      served: true,
      declared: search,
      asked: places,
      calls: [places],
      gap,
      body: { restarted: true },
    });
    expect(r.delivered).toBe(true);
    expect(r.assessment.standing).toBe('not-sure');
  },
);

it.each(['log: ORDER-123', 'log: billings', 'billings', 'ORDER-123'])(
  'checks resolved identifiers and aliases in a gap %s',
  async (what) => {
    const names = { ...A, log: ['orders'] };
    const wire = describedResult({
      facts: [{ entity: 'orders', answer: true }],
      provenance: { source: 'audit', measuredAt: '2026-12-21T12:00:00.000Z' },
      resolved: [{ argument: 'log', id: 'ORDER-123', name: 'orders', aliases: ['billings'] }],
      coverage: { notChecked: [{ what, why: detail }] },
    });
    const r = await verify({
      served: false,
      declared: search,
      asked: names,
      calls: [names],
      wire,
      body: { restarted: true },
    });
    expect(r.report.checks[1].reason).toBe('search-other');
    expect(r.assessment.standing).toBe('not-sure');
  },
);

// The question and the call may each write a part in their own way. A gap must reach the part under
// both names, or a name known only from the question clears the warning and excludes nothing.
type Part = ToolSearch['arguments'][number];
type Bears = NonNullable<ToolSearch['gaps']>[number]['bears'];
const said = { Boston: ['metro area'], 'Caf\u00e9': ['old town'], 'new york': ['big apple'] };
const city: Part = { name: 'city', role: 'filter', said };
const twice: Part = { ...city, said: { Boston: ['metro area'], BOSTON: ['the hub'] } };
const level: Part = { name: 'level', role: 'filter', said: { critical: ['sev1'] } };
const store: Part = {
  name: 'store',
  role: 'source',
  whenOmitted: 'primary',
  said: { primary: ['main store'] },
};
const listedStore: Part = { ...store, name: 'level' };
const unit = { region: 'east', unit: 7 };
const swapped = { unit: 7, region: 'east' };
const written: [string, Part, unknown, unknown, string, Bears?][] = [
  ['object keys', { name: 'unit', role: 'filter' }, unit, swapped, 'unit: ' + JSON.stringify(unit)],
  ['letter case', city, 'Boston', 'boston', 'metro area', { filter: 'city' }],
  ['Unicode letters', city, 'Caf\u00e9', 'Cafe\u0301', 'old town', { filter: 'city' }],
  ['spaces', city, 'new york', 'new  york', 'big apple', { filter: 'city' }],
  ['two declared spellings', twice, 'Boston', 'boston', 'the hub', { filter: 'city' }],
  ['a word after its argument', city, 'Boston', 'boston', 'city: metro area', { filter: 'city' }],
  ['a list of one', level, ['critical'], ['critical'], 'level: sev1', { filter: 'level' }],
  ['a value in a list', level, ['critical'], ['critical'], 'level: critical', { filter: 'level' }],
  ['a default source', store, 'primary', 'PRIMARY', 'the audit logs', 'source'],
  ['a word for a default source', store, 'primary', 'PRIMARY', 'main store', 'source'],
  ['a default source in a list', listedStore, ['primary'], ['primary'], 'the audit logs', 'source'],
];
describe.each(written)('one part written in two ways: %s', (_, part, one, two, what, bears) => {
  const declared: ToolSearch = { ...search, arguments: [search.arguments[0], part] };
  const lookup = (asked: unknown, sent: unknown, served: boolean) => ({
    served,
    declared,
    asked: { log: ['A'], [part.name]: asked },
    calls: [{ log: ['A'], [part.name]: sent }],
    body: { restarted: true },
  });
  const pairs = [
    [one, one],
    [one, two],
    [two, one],
    [two, two],
  ];

  it.each([false, true])(
    'has one label with and one without the gap, served=%s',
    async (served) => {
      for (const [asked, sent] of pairs) {
        const query = lookup(asked, sent, served);
        expect((await verify(query)).assessment.standing).toBe('known');
        for (const channel of ['notChecked', 'cannotCover'] as const) {
          const r = await verify({ ...query, exclusions: { [channel]: [{ what, why: detail }] } });
          expect(r.report.checks[1].reason).toBe('search-other');
          expect(r.delivered).toBe(false);
          expect(r.assessment.standing).toBe('not-sure');
        }
        if (!bears) continue;
        const limited = { ...declared, gaps: [{ what, why: detail, bears }] };
        const r = await verify({ ...query, declared: limited });
        expect(r.delivered).toBe(false);
        expect(r.assessment.standing).toBe('not-sure');
      }
    },
  );
});

// Every declared limit stays visible. A filter that explicitly excludes the searched value also prevents strict delivery.
const cities: Part = { ...city, said: { Boston: ['metro area'], Denver: ['mile high'] } };
it.each([
  [city, 'Boston', 'the metro area', false],
  [city, 'Boston', 'metro-area kiosks', false],
  [city, 'boston', 'BOSTON before March', false],
  [city, 'Boston North', 'Boston', false],
  [city, 'Boston', 'the archived logs', false],
  [city, 'Boston', 'audit logs before March', false],
  [{ ...cities, name: 'level' }, ['Boston', 'Denver'], 'level: Boston', false],
  [{ ...cities, name: 'level' }, ['Boston', 'Denver'], 'mile high', false],
  [{ ...cities, name: 'level' }, ['Boston', 'Denver'], 'level: Chicago', false],
  [city, 'IN', 'calls kept in paper files', false],
  [city, 'IN', 'the IN kiosks', false],
  [city, 'Boston', 'kiosks with no feed', false],
  [city, 'Boston', 'kiosks with no feed', true, ['Denver']],
  [city, 'Boston', 'kiosks with no feed', false, ['Denver', 'boston']],
] as const)('for %j = %j, a fixed limit on %s permits delivery=%s', async (...row) => {
  const [part, sent, what, delivered, values] = row;
  const request = { log: ['A'], [part.name]: sent };
  for (const served of [false, true]) {
    const r = await verify({
      served,
      declared: {
        ...search,
        arguments: [search.arguments[0], part],
        gaps: [{ what, why: detail, bears: { filter: part.name, ...(values && { values }) } }],
      },
      asked: request,
      calls: [request],
      body: { restarted: true },
    });
    expect(r.delivered).toBe(delivered);
    expect(r.assessment.standing).toBe('not-sure');
  }
});

// A label starts with the argument's own name, whatever that name looks like.
it.each([
  ['store', 'Store Orders'],
  ['store', 'STORE: orders'],
  ['store 2', 'store 2 Orders'],
  ['store:2', 'store:2:Orders'],
  ['store-name', 'store-name : orders'],
])('reads the argument %s in the skipped place %s', async (name, what) => {
  const declared = { ...search, arguments: [{ name, role: 'population' as const }] };
  const places = (...list: string[]) => ({ [name]: list });
  const cases = [
    [places('orders'), 'not-sure', false],
    [places('orders', 'returns'), 'not-sure', true],
  ] as const;
  for (const [request, standing, sent] of cases) {
    const query = { served: true, asked: request, calls: [request], body: { restarted: true } };
    const limited = { ...declared, gaps: [{ what, why: detail, bears: 'population' as const }] };
    for (const r of [
      await verify({ ...query, declared, gap: what }),
      await verify({ ...query, declared: limited }),
    ]) {
      expect(r.delivered).toBe(sent);
      expect(r.assessment.standing).toBe(standing);
    }
  }
});

// A tool may leave the space out of its label. That never makes one place of two.
it.each([
  ['web:01', 'web 01'],
  ['web 01', 'log: web:01'],
  ['prod returns', 'prod: returns'],
  ['s3://returns', 's3 //returns'],
])('keeps the doubt when %s was requested and the tool skipped %s', async (place, what) => {
  for (const called of [['orders'], ['orders', place]]) {
    const r = await verify({
      served: true,
      declared: search,
      asked: { ...A, log: ['orders', place] },
      calls: [{ ...A, log: called }],
      gap: what,
      body: { restarted: true },
    });
    expect(r.delivered).toBe(true);
    expect(r.assessment.standing).toBe('not-sure');
  }
});

it.each([
  ['BOS-7', false],
  ['metro area', false],
  ['Boston', false],
  ['DEN-1', true],
] as const)('joins every name of one log before %s excludes it', async (what, supported) => {
  const log = ['Boston', 'metro area', 'Denver'].slice(0, supported ? 3 : 2);
  const rows = [
    { argument: 'log', id: 'BOS-7', name: 'Boston' },
    { argument: 'log', id: 'BOS-7', aliases: ['metro area'] },
    ...(supported ? [{ argument: 'log', id: 'DEN-1', name: 'Denver' }] : []),
  ];
  for (const resolved of [rows, [...rows].reverse()]) {
    const r = await verify({
      served: false,
      declared: search,
      asked: { ...A, log },
      calls: [{ ...A, log }],
      wire: describedResult({
        facts: [{ entity: 'Boston', answer: true }],
        provenance: { source: 'audit', measuredAt: '2026-12-21T12:00:00.000Z' },
        resolved,
        coverage: { notChecked: [{ what: 'log: ' + what, why: detail }] },
      }),
      body: { restarted: true },
    });
    expect(r.assessment.standing).toBe('not-sure');
    expect(r.delivered).toBe(supported);
  }
});

// One name can fit rows of two IDs. The exact spelling decides, whatever the order of the rows.
it.each([
  ['orders', 'ORD-2', false],
  ['orders', 'ORD-1', true],
  ['ORD-3', 'returns', false],
  ['ORD-3', 'ORD-4', true],
])('takes %s for its own row, so a skipped %s is delivered: %s', async (called, what, sent) => {
  const rows = [
    { argument: 'log', id: 'ORD-1', name: 'Orders' },
    { argument: 'log', id: 'ORD-2', name: 'orders' },
    { argument: 'log', id: 'ORD-4', name: 'ORD-3' },
    { argument: 'log', id: 'ORD-3', name: 'returns' },
  ];
  for (const resolved of [rows, [...rows].reverse()]) {
    const request = { ...A, log: [called] };
    const r = await verify({
      served: false,
      declared: search,
      asked: request,
      calls: [request],
      wire: describedResult({
        facts: [{ entity: called, answer: true }],
        provenance: { source: 'audit', measuredAt: '2026-12-21T12:00:00.000Z' },
        resolved,
        coverage: { notChecked: [{ what: 'log: ' + what, why: detail }] },
      }),
      body: { restarted: true },
    });
    expect(r.delivered).toBe(sent);
    expect(r.assessment.standing).toBe('not-sure');
  }
});

// The tool declares its limit in people's words. Only the returned rows tie them to the ID that was searched.
it.each([
  ['the orders log before March', 'not-sure'],
  ['the returns log before March', 'not-sure'],
])('for a log searched by its ID, a fixed limit on %s leaves %s', async (what, standing) => {
  const request = { ...A, log: ['ORD-1'] };
  const r = await verify({
    served: false,
    declared: { ...search, gaps: [{ what, why: detail, bears: 'population' }] },
    asked: request,
    calls: [request],
    wire: describedResult({
      facts: [{ entity: 'orders', answer: true }],
      provenance: { source: 'audit', measuredAt: '2026-12-21T12:00:00.000Z' },
      resolved: [{ argument: 'log', id: 'ORD-1', name: 'orders' }],
    }),
    body: { restarted: true },
  });
  expect(r.delivered).toBe(true);
  expect(r.assessment.standing).toBe(standing);
});

// The question names a part that the call did not search, so a gap on it excludes nothing that was searched.
it.each(['log: any', 'log: ANY'])(
  'keeps the warning when every log was asked about, one was searched and the tool skipped %s',
  async (gap) => {
    const r = await verify({
      served: true,
      declared: every,
      asked: anywhere,
      calls: [A],
      gap,
      body: { restarted: true },
    });
    expect(r.delivered).toBe(true);
    expect(r.assessment.standing).toBe('not-sure');
  },
);

it.each([
  ['the only log in another case', ['orders'], 'ORDERS', false, 'not-sure'],
  ['one log that the question lists twice', ['orders', 'ORDERS'], 'ORDERS', false, 'not-sure'],
  ['a log that nobody asked about', ['orders'], 'returns', true, 'not-sure'],
  ['another requested log in another case', ['orders', 'returns'], 'RETURNS', true, 'not-sure'],
] as const)('reads a plain list that skipped %s', async (_, asked, skipped, sent, standing) => {
  for (const served of [false, true]) {
    const r = await verify({
      served,
      asked: [...asked],
      listed: { checked: ['orders'], notChecked: [skipped] },
      body: { restarted: true },
    });
    expect(r.delivered).toBe(sent);
    expect(r.assessment.standing).toBe(standing);
  }
});

// Keep even an unrelated reported restriction visible.
it.each([
  ['host-side multipathing', true, 'not-sure'],
  ['returns', true, 'not-sure'],
  ['orders before March', true, 'not-sure'],
  ['ORDERS', false, 'not-sure'],
] as const)('reads a plain list that can never cover %s', async (what, sent, standing) => {
  const r = await verify({
    served: true,
    asked: ['orders', 'returns'],
    listed: { checked: ['orders'], cannotCover: [{ what, why: detail }] },
    body: { restarted: true },
  });
  expect(r.delivered).toBe(sent);
  expect(r.assessment.standing).toBe(standing);
});

for (const served of [true, false]) {
  it('does not silently discard a malformed reported read', async () => {
    const body = { restarted: false };
    const wire = {
      af_coverage: {
        checked: 'declared',
        period: { queried: { from: '2026-12-20T10:00:00Z', to: '2026-12-20T12:00:00Z' } },
      },
      result: body,
    };
    const r = await verify({ served, declared: search, asked: A, calls: [A], wire, body });
    expect(r.delivered).toBe(false);
    expect(r.assessment.standing).toBe('not-sure');
  });
}
