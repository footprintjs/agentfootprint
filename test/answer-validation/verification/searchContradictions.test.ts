import { describe, expect, it } from 'vitest';
import { assessAnswer } from '../../../src/observe.js';
import { A, both, search, verify } from './searchFixture.js';

const labels = [
  'the audit logs',
  'restart requests',
  'cluster: cluster-7',
  'week: 2026-W51',
  'log: A',
];
const why = 'private lookup details';
const queried = { from: '2026-12-15T09:00:00Z', to: '2026-12-15T10:00:00Z' };

describe.each([false, true])('contradictory declared searches, served=%s', (served) => {
  describe.each(['notChecked', 'cannotCover'] as const)('%s', (channel) => {
    const searchOfA = (what: string) => ({
      served,
      declared: search,
      calls: [A],
      asked: both,
      exclusions: { [channel]: [{ what, why }] },
    });

    it.each(labels)('withholds a match that depends on excluded %s', async (label) => {
      const { report, assessment, delivered, saved } = await verify({
        ...searchOfA(label),
        body: { restarted: true },
      });
      const row = saved.snapshot.sharedState.coverageDeclared[0];
      expect(row.checked).toContainEqual(expect.objectContaining({ what: label }));
      expect(row[channel]).toContainEqual({ what: label, why });
      expect(delivered).toBe(false);
      expect(report.checks[1]).toMatchObject({
        path: '/restarted',
        disposition: 'unreachable',
        reason: 'search-other',
      });
      expect(assessment.standing).toBe('not-sure');
      expect(report.searchCoverage?.fields[0].missing).toEqual(
        label === 'log: A' ? ['A', 'B'] : ['B'],
      );
      const disclosed = JSON.stringify([report, assessment.reasons]);
      expect(disclosed).not.toContain(label);
      expect(disclosed).not.toContain(why);
      expect(disclosed).not.toContain(A.cluster);
      expect(disclosed).not.toContain(A.week);
    });

    it.each(['status: open', `period: ${queried.from} to ${queried.to}`, 'log: B'])(
      'checks fixed qualifiers and the reported period on an exact search excluding %s',
      async (label) => {
        const { report, assessment, delivered } = await verify({
          ...searchOfA(label),
          declared: { ...search, fixed: [{ name: 'status', value: 'open', said: ['open'] }] },
          asked: A,
          period: { queried, held: queried },
          body: { restarted: true },
        });
        // Nobody asked about B, so the match may be delivered but the warning stays.
        expect(delivered).toBe(label === 'log: B');
        expect(assessment.standing).toBe('not-sure');
        expect(JSON.stringify([report, assessment.reasons])).not.toContain(label);
      },
    );

    it('keeps a match in A when only B was skipped and checks the saved exclusion', async () => {
      const { saved, assessment, delivered } = await verify({
        ...searchOfA('log: B'),
        body: { restarted: true },
      });
      expect(delivered).toBe(true);
      expect(assessment.standing).toBe('not-sure');
      expect(assessment.reasons.map((r) => r.reason)).toContain('coverage-gap');
      saved.snapshot.sharedState.coverageDeclared[0][channel][0].what = 'week: 2026-W51';
      expect(assessAnswer(saved).standing).toBe('not-sure');
    });

    it('requires complete coverage for false, zero and an exact total', async () => {
      const { report, delivered, assessment } = await verify({
        ...searchOfA('cluster: cluster-7'),
        asked: A,
        body: { restarted: false, restarts: 0, requests: 3 },
      });
      expect(delivered).toBe(false);
      expect(report.checks.slice(1)).toMatchObject(
        ['/restarted', '/restarts', '/requests'].map((path) => ({
          path,
          disposition: 'unreachable',
          reason: 'search-incomplete',
        })),
      );
      expect(assessment.standing).toBe('not-sure');
    });

    it('cannot credit a partial match after coverage is redacted', async () => {
      const { delivered, assessment } = await verify({
        ...searchOfA('log: B'),
        body: { restarted: true },
        redact: true,
      });
      expect(delivered).toBe(false);
      expect(assessment.standing).not.toBe('known');
    });
  });
});

it('refuses a duplicate native coverage row even if the original index still matches', async () => {
  const { saved } = await verify({
    served: false,
    declared: search,
    calls: [A],
    asked: A,
    body: { restarted: true },
  });
  expect(assessAnswer(saved).standing).toBe('known');
  const rows = saved.snapshot.sharedState.coverageDeclared;
  rows.push(structuredClone(rows[0]));
  expect(assessAnswer(saved).standing).toBe('not-sure');
});

for (const served of [false, true]) {
  for (const declared of [false, true]) {
    const lookup = declared
      ? { declared: search, asked: A, calls: [A] }
      : { listed: { checked: ['A'] }, asked: ['A'] };
    describe(`tool status, served=${served}, declared=${declared}`, () => {
      it.each(['partial', 'pending'] as const)('does not finish a %s search', async (status) => {
        const { delivered, assessment, report } = await verify({
          served,
          ...lookup,
          status,
          body: { restarted: false, restarts: 0 },
        });
        expect(delivered).toBe(false);
        expect(assessment.standing).not.toBe('known');
        expect(
          report.checks.filter((c) => c.path && c.disposition === 'checked-pass'),
        ).toHaveLength(0);
      });
      it('does not count a partial result as the exact total', async () => {
        const { delivered } = await verify({
          served,
          ...lookup,
          status: 'partial',
          body: { restarts: 3 },
        });
        expect(delivered).toBe(false);
      });
      it('does not support a positive answer from an explicit absence', async () => {
        const { delivered, assessment } = await verify({
          served,
          ...lookup,
          status: 'absent',
          body: { restarted: true, restarts: 3 },
        });
        expect(delivered).toBe(false);
        expect(assessment.standing).not.toBe('known');
      });
      if (!served)
        it('keeps the observed match even when the search was partial', async () => {
          const { delivered } = await verify({
            served,
            ...lookup,
            status: 'partial',
            body: { restarted: true },
          });
          expect(delivered).toBe(true);
        });
    });
  }
}
