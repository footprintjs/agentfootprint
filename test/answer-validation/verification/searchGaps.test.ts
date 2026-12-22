import { describe, expect, it } from 'vitest';
import { describedResult } from '../../../src/index.js';
import { assessAnswer } from '../../../src/observe.js';
import { A, both, search, verify } from './searchFixture.js';

const detail = 'private coverage note';
const ambiguous = [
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

      it.each([
        ['log: B', A],
        ['B', both],
        ['log: B', both],
      ] as const)(
        'keeps a distinct missing place %s separate from the match',
        async (what, asked) => {
          const { delivered, assessment } = await verify(lookup(what, asked));
          expect(delivered).toBe(true);
          expect(assessment.standing).toBe('known');
        },
      );

      it('keeps a match only while at least one requested place remains', async () => {
        const query = lookup('log: B', both, both);
        const { delivered, assessment, saved } = await verify(query);
        expect(delivered).toBe(true);
        expect(assessment.standing).toBe('known');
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
    expect(r.assessment.standing).toBe('known');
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
