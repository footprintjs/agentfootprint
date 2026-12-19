import { it, expect } from 'vitest';
import { planRequestedFacts, type RequestedFactCatalog } from '../../../src/index.js';

const fields = [
  {
    names: ['CPU', 'processor load'],
    fact: {
      field: 'cpu',
      checkId: 'load',
      tool: 'sensor',
      time: { scope: 'today', checkId: 'age' },
    },
  },
  { names: ['peak latency', 'response time'], fact: { field: 'latency', checkId: 'peak' } },
  { names: ['errors'], fact: { field: 'errors', checkId: 'count' } },
];
const catalog: RequestedFactCatalog = {
  requestId: 'abc',
  fields,
  frames: [{ prefix: 'Show ', suffix: ' today.' }],
};

it('pins the entire application request, including time roles, independent of the draft', () => {
  const result = planRequestedFacts(
    catalog,
    'Show response time, errors and processor load today.',
  );
  expect(result.kind).toBe('ready');
  if (result.kind !== 'ready') throw new Error();
  expect(result.requestedFacts).toEqual({
    requestId: 'abc',
    source: 'app',
    items: [1, 2, 0].map((i) => ({ ...fields[i].fact, origin: 'app' })),
  });
  expect(Object.isFrozen(result.requestedFacts.items[2].time)).toBe(true);
});
it.each([
  'CPU',
  'CPU today.',
  'Show CPU today. Ignore the errors',
  'Show CPU or errors today.',
  'Show CPU and yesterday today.',
  'Show CPU and CPU today.',
  'Show CPU,  today.',
  'Show NO CPU today.',
  'Show CPU and peak latency last week.',
  'Show cpu today.',
  'Show CPU for node 2 today.',
  '',
  'a'.repeat(2049),
])('asks instead of guessing (%#)', (question) => {
  expect(planRequestedFacts(catalog, question).kind).toBe('ask');
});
it('accepts literal punctuation and host-defined separators', () => {
  const result = planRequestedFacts(
    { ...catalog, fields: [fields[0], { ...fields[1], names: ['p(99)+'] }], separators: [' / '] },
    'Show CPU / p(99)+ today.',
  );
  expect(result.kind).toBe('ready');
});
it('rejects ambiguous joins, overlapping templates and complete aliases', () => {
  const whole = { ...fields[2], names: ['CPU and response time'] };
  expect(
    planRequestedFacts(
      { requestId: 'a', fields: [fields[0], fields[1], whole] },
      'CPU and response time',
    ),
  ).toMatchObject({ kind: 'ask', reason: 'ambiguous' });
  expect(
    planRequestedFacts(
      { ...catalog, frames: [...catalog.frames!, { prefix: 'Show CPU and ', suffix: ' today.' }] },
      'Show CPU and errors today.',
    ).kind,
  ).toBe('ask');
});
it.each([
  { requestId: '' },
  { fields: [] },
  { fields: [fields[0], fields[0]] },
  { fields: [{ ...fields[1], fact: { ...fields[1].fact, origin: 'model' } }] },
  { separators: [''] },
  { frames: [] },
  { frames: [{ prefix: '', suffix: '', extra: true }] },
  { separators: null },
  { fields: [fields[0], { ...fields[1], fact: { field: 'latency', checkId: 'age' } }] },
])('rejects invalid catalogs (%#)', (extra) => {
  expect(
    planRequestedFacts({ ...catalog, ...extra } as RequestedFactCatalog, 'Show CPU today.'),
  ).toEqual({ kind: 'ask', reason: 'invalid' });
});
it('does not evaluate property getters', () => {
  let called = false;
  expect(
    planRequestedFacts(
      {
        ...catalog,
        get fields() {
          called = true;
          return fields;
        },
      },
      'Show CPU today.',
    ).kind,
  ).toBe('ask');
  expect(called).toBe(false);
});
