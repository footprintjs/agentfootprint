import { seedEvidenceRevision } from '../../../../src/core/agent/stages/seedEvidenceRevision.js';
import { expect, it } from 'vitest';
import { findingsContext } from '../../../../src/core/agent/findings/context.js';
import {
  checkpointDisputes,
  priorDisputes,
  rememberDisputes,
} from '../../../../src/core/agent/findings/prior.js';
import { standingRowsFrom } from '../../../../src/core/agent/findings/ledger.js';
import type { FindingsLedger } from '../../../../src/core/agent/findings/types.js';
import { FINDINGS_DATA_FRAME_PREFIX as prefix } from '../../../../src/lib/saidByPerson.js';

const read = (id: string, key: number) => ({
  role: 'tool' as const,
  toolCallId: id,
  toolName: 'lookup',
  content: 'synthetic',
  callOccurrenceKey: [key, 2, 3, 4, 0] as const,
});
const note = (id: string, key: number, value: number) =>
  standingRowsFrom(
    [{ ...read(id, key), result: 'synthetic' }],
    {
      previous: [
        {
          toolCallId: id,
          standing: 'fact',
          line: 'line ' + value,
          assertions: [{ subject: { kind: 'test', id: 'a' }, predicate: 'count', value }],
        },
      ],
    },
    'answer',
    2,
  ).map((row) => ({ ...row, callOccurrenceKey: read(id, key).callOccurrenceKey }));
const flags = { values: [{ value: '75', shape: 'number' }] };
const old = note('first', 1, 75);
const source = read('first', 1);
const rows: FindingsLedger = [
  ...old,
  ...note('other', 8, 72),
  {
    kind: 'basis',
    toolCallId: 'first',
    toolName: 'lookup',
    callOccurrenceKey: source.callOccurrenceKey,
    basis: 'direct',
    iteration: 1,
    proposition: 'count 75',
  },
  {
    kind: 'contingent',
    declaredOn: 'answer',
    value: '75',
    iteration: 3,
    carriers: [{ toolCallId: 'first', standing: 'open' }],
  },
];
const view = (ledger: FindingsLedger, mask: unknown, messages = [source, read('other', 8)]) =>
  findingsContext(messages, ledger, undefined, undefined, { mask });
const parse = (text: string) => JSON.parse(text.slice(prefix.length));

it('suppresses the entire uncertain prefix including secondary projections, preserving a fresh read', () => {
  const mask = rememberDisputes(rows, undefined);
  const extended = [...rows, ...note('first', 1, 75), ...note('new', 9, 83)];
  const result = view(extended, mask, [source, read('other', 8), read('new', 9)]);
  expect(result).not.toMatch(/75|72/);
  const frame = parse(result);
  expect(frame.review.status).toBe('unavailable');
  expect(frame.data.facts).toHaveLength(1);
  expect(frame.data.facts[0].assertions[0].value).toBe(83);
  expect(frame.data.conflicts).toEqual([]);
  expect(frame.data.contingent).toEqual([]);
});

it('does not reintroduce the unsupported assertion through its accompanying text, conflicts or derived notes', () => {
  const mask = rememberDisputes(rows, flags);
  const result = view(rows, mask);
  expect(result).not.toContain('75');
  expect(parse(result).data.facts[0].assertions[0].value).toBe(72);
  expect(parse(result).data.conflicts).toEqual([]);
  expect(parse(result).data.contingent).toEqual([]);
  expect(JSON.stringify(mask)).not.toMatch(/count|line 75|first|lookup|synthetic/);
});

it('keeps later native occurrences separate even with the same public ID', () => {
  const mask = rememberDisputes(old, flags);
  for (const value of [75, 82]) {
    const result = view([...old, ...note('first', 9, value)], mask, [read('first', 9)]);
    expect(parse(result).data.facts[0].assertions[0].value).toBe(value);
  }
});

it('keeps an unbound legacy declaration in history only', () => {
  const ledger = old.map(({ callOccurrenceKey: _, ...other }) => other);
  const legacy = { ...source, callOccurrenceKey: undefined };
  const mask = rememberDisputes(ledger, flags);
  const result = findingsContext([legacy], ledger, undefined, undefined, { mask });
  expect(parse(result).review.status).toBe('unavailable');
  expect(parse(result).data.facts).toEqual([]);
  expect(JSON.stringify(ledger)).toContain('75');
});

it('refuses clipped, missing, oversized and redirected saved masks', () => {
  const mask = rememberDisputes(rows, flags);
  for (const damaged of [
    undefined,
    'REDACTED',
    { ...mask, cuts: [] },
    { ...mask, cuts: [{ index: 1, assertions: [0] }] },
    { ...mask, binding: 'x'.repeat(65537) },
  ]) {
    const result = view(rows, damaged);
    expect(parse(result).review.status).toBe('unavailable');
    expect(parse(result).data.facts).toEqual([]);
    expect(result).not.toContain('75');
  }
});

it('merges successive disputes and preserves time-only corrections without widening a mask', () => {
  const first = rememberDisputes(rows, flags);
  const time = rememberDisputes(rows, { values: [], timeOnly: true }, first);
  expect(time.retry).toBe('time');
  expect(view(rows, time)).toEqual(view(rows, first));
  const both = rememberDisputes(rows, { values: [{ value: '72', shape: 'number' }] }, first);
  expect(view(rows, both)).not.toMatch(/75|72/);
});

it('limits a saturated or clipped lexical mask to what already existed', () => {
  for (const carrier of [
    { values: Array(12).fill(flags.values[0]) },
    { values: [{ value: '75…', shape: 'number' }] },
  ]) {
    const mask = rememberDisputes(old, carrier);
    const frame = parse(view([...old, ...note('other', 8, 75)], mask));
    expect(frame.review.status).toBe('unavailable');
    expect(frame.data.facts.map((f: { toolCallId: string }) => f.toolCallId)).toEqual(['other']);
  }
});

it.each(['other', 'time'] as const)(
  'keeps supported notes through a %s retry, crash, resumption and new question',
  (retry) => {
    const carrier =
      retry === 'time'
        ? { timeOnly: true as const, values: [], candidates: 0, lookedUp: 0 }
        : undefined;
    const marker = checkpointDisputes(
      {
        findingsLayout: 'late-v2',
        findingsLedger: rows,
        evidenceRevisionSpent: true,
        evidenceUnsupported: carrier,
      },
      'run',
    );
    const restored = priorDisputes({
      version: 2,
      history: [],
      originalInput: { message: 'Question' },
      runId: 'run',
      lastCompletedIteration: 2,
      checkpointedAt: 3,
      evidenceRecovery: { revisionSpent: true },
      findingsLedger: rows,
      ...marker,
    });
    expect(restored).toMatchObject({ cuts: [], unknownThrough: 0, retry });
    const state = {
      findingsLayout: 'late-v2' as const,
      findingsLedger: rows,
      findingsDisputes: restored,
    };
    seedEvidenceRevision(
      state as unknown as Parameters<typeof seedEvidenceRevision>[0],
      {
        findings: true,
        hasEvidenceRevision: true,
        consumePendingEvidenceRecovery: () => ({ revisionSpent: true }),
      } as Parameters<typeof seedEvidenceRevision>[1],
      false,
    );
    const again = checkpointDisputes(state, 'second');
    expect(again.findingsDisputes).toMatchObject({ cuts: [], unknownThrough: 0, retry });
    expect(view(rows, again.findingsDisputes)).toContain('72');
  },
);

it('withholds the prior prefix if its source addresses cannot fit', () => {
  const mask = rememberDisputes(
    old,
    flags,
    undefined,
    Array.from({ length: 1025 }, (_, i) => read('read', i)),
  );
  expect(mask.unknownThrough).toBe(old.length);
  expect(parse(view(old, mask)).data.facts).toEqual([]);
});
