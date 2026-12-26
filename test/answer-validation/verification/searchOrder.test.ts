import { expect, it } from 'vitest';
import { describedResult } from '../../../src/index.js';
import { search, verify } from './searchFixture.js';

const entity = (id: string, ...aliases: string[]) => ({ argument: 'log', id, aliases });
const first = entity('ORD-123', 'orders');
const second = entity('ORD-999', 'orders');
const gap = { what: 'log: ORD-999', why: 'offline' };
const body = { restarted: true };
const declared = { ...search, arguments: [{ name: 'log', role: 'population' as const }] };

for (const channel of ['notChecked', 'cannotCover', 'fixed', 'none'] as const) {
  for (const [name, log, rows, ambiguous] of [
    ['same alias', ['orders'], [first, second], true],
    ['alias beside ID', ['orders', second.id], [first, second], true],
    ['folded collision', ['ORDERS'], [first, second], true],
    ['two IDs', [first.id, second.id], [first, second], false],
    ['ID before alias', [first.id], [first, entity(second.id, first.id)], false],
    ['one ID', ['orders'], [first, entity(first.id, 'storefront')], false],
    ['unique exact', ['orders'], [first, entity(second.id, 'ORDERS')], false],
  ] as const) {
    it(name + ' via ' + channel + ' has one decision in either order', async () => {
      const asked = { log: [...log] };
      const read = async (reverse: boolean) => {
        const resolved = reverse ? [...rows].reverse() : [...rows];
        // The fact is fixed independently of which resolution row comes first.
        const wire = describedResult({
          facts: [{ entity: ambiguous ? second.id : first.id, answer: true }],
          provenance: { source: 'audit', measuredAt: '2026-12-21T12:00:00Z' },
          resolved,
          ...(channel === 'notChecked' || channel === 'cannotCover'
            ? { coverage: { [channel]: [gap] } }
            : {}),
        });
        const { delivered, assessment, report } = await verify({
          body,
          wire,
          asked,
          calls: [asked],
          served: false,
          declared:
            channel === 'fixed'
              ? { ...declared, gaps: [{ ...gap, bears: 'population' }] }
              : declared,
        });
        return [
          delivered,
          assessment.standing,
          report.checks.find((c) => c.path === '/restarted')?.reason,
        ];
      };
      const forward = await read(false);
      expect(await read(true)).toEqual(forward);
      expect(forward.slice(0, 2)).toEqual([
        !ambiguous,
        ambiguous || channel !== 'none' ? 'not-sure' : 'known',
      ]);
    });
  }
}

for (const city of ['Boston', 'Denver']) {
  it.each(['archive', 'archive storage', 'city: ' + city])(
    'keeps a declared ' + city + ' restriction under the label %s',
    async (what) => {
      const { assessment, delivered, report } = await verify({
        served: false,
        body,
        asked: { log: ['orders', 'archive'], city: 'Boston' },
        calls: [{ log: ['orders'], city: 'Boston' }],
        declared: {
          ...declared,
          arguments: [...declared.arguments, { name: 'city', role: 'filter' }],
          gaps: [{ what, why: 'offline', bears: { filter: 'city', values: [city] } }],
        },
      });
      expect(assessment.standing).toBe('not-sure');
      expect(assessment.reasons.map((r) => r.reason)).toContain('coverage-gap');
      expect(delivered).toBe(city !== 'Boston');
      expect(JSON.stringify(report)).not.toContain('offline');
    },
  );
}

it.each([
  { values: [['low'], ['HIGH']], allowed: false },
  { values: [['low', 'high']], allowed: false },
  { values: [['low']], allowed: true },
  { values: [['other']], allowed: true },
  { values: [undefined], allowed: false },
])('combines typed exclusions for a list %j', async ({ values, allowed }) => {
  const sent = { log: ['A'], level: ['low', 'high'] };
  const { assessment, delivered } = await verify({
    served: false,
    body,
    asked: sent,
    calls: [sent],
    declared: {
      ...declared,
      arguments: [...declared.arguments, { name: 'level', role: 'filter' }],
      gaps: values.map((list, i) => ({
        what: i ? 'archive' : 'log: A',
        why: 'unavailable',
        bears: { filter: 'level', ...(list && { values: list }) },
      })),
    },
  });
  expect(delivered).toBe(allowed);
  expect(assessment.standing).toBe('not-sure');
  expect(assessment.reasons.map((r) => r.reason)).toContain('coverage-gap');
});

it.each(['query', 'match'] as const)('does not bind a %s to an entity by name', async (role) => {
  const sent = { term: 'orders' };
  const wire = describedResult({
    facts: [{ entity: first.id, answer: true }],
    provenance: { source: 'audit', measuredAt: '2026-12-21T12:00:00Z' },
    resolved: [first, second].map((entry) => ({ ...entry, argument: 'term' })),
  });
  const { delivered } = await verify({
    served: false,
    body,
    wire,
    asked: sent,
    calls: [sent],
    declared: { ...declared, arguments: [{ name: 'term', role }] },
  });
  expect(delivered).toBe(true);
});
