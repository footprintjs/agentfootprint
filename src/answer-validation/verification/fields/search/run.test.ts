import { expect, it } from 'vitest';
import type { SearchCall } from '../../../../semantics/coverage/search/compose.js';
import { stableJson } from '../../../../lib/stableJson.js';
import { sha256Hex } from '../../../../lib/sha256.js';
import { SearchRun } from './run.js';

const row = {
  toolName: 'audit',
  toolCallId: 'one',
  kind: 'ledger',
  callOccurrenceKey: [1, 2, 3, 4, 0],
  checked: [{ what: 'A' }],
  notChecked: [],
  cannotCover: [],
};
const run = () => new SearchRun('audit', 'one', '1.2.3.4.0', { log: 'A' });

it('requires a unique native address in addition to matching provider IDs', () => {
  const current = run();
  const foreign = { ...row, callOccurrenceKey: [5, 6, 7, 8, 0] };
  current.record([foreign, row]);
  expect(current.evidence()?.index).toBe(1);
  expect(Object.isFrozen(current.evidence()?.row)).toBe(true);
  for (const rows of [
    [row, row],
    [foreign],
    [{ ...row, toolCallId: 'other' }],
    [{ ...row, toolName: 'wrong' }],
    [],
  ]) {
    current.record(rows);
    expect(current.evidence()).toBeUndefined();
  }
});

it('declines changed arguments, rejected declarations and duplicate compositions', () => {
  const call: SearchCall = {
    toolName: 'audit',
    toolCallId: 'one',
    iteration: 1,
    resultId: 'result',
    handle: 'r1',
    origin: 'local',
    args: { log: 'A' },
    search: {
      source: { what: 'the logs', said: ['logs'] },
      subject: { what: 'restart requests', said: ['restart'] },
      arguments: [{ name: 'log', role: 'population' }],
    },
  };
  const current = run();
  current.compose(call, true);
  current.record([row]);
  expect(current.evidence()?.declaration?.resultId).toBe('result');
  current.compose(call, true);
  current.record([row]);
  expect(current.evidence()).toBeUndefined();
  const changed = run();
  changed.compose({ ...call, args: { log: 'B' } }, true);
  changed.record([row]);
  expect(changed.evidence()).toBeUndefined();
  const rejected = run();
  rejected.compose(call, false);
  rejected.record([row]);
  expect(rejected.evidence()).toBeUndefined();
});

it('does not execute a ledger getter or accept over-limit rows', () => {
  const current = run();
  let called = false;
  const list = Object.defineProperty([], 0, {
    get: () => {
      called = true;
      return row;
    },
  });
  current.record(list);
  expect(current.evidence()).toBeUndefined();
  expect(called).toBe(false);
  current.record([{ ...row, checked: [{ what: 'a'.repeat(128 * 1024) }] }]);
  expect(current.evidence()).toBeUndefined();
});

it('requires a new investigation for a pre-period-check checkpoint', () => {
  const args = { log: 'A' };
  const old = ['p', stableJson(args), 'b', 0, row, null, ''];
  const pin = run().pin([row], 'b', 'p', args);
  expect(pin).toBe('0///' + sha256Hex(stableJson(['search-pin-v5', ...old])!));
  expect(pin).not.toBe('0///' + sha256Hex(stableJson(old)!));
  for (const version of ['search-pin-v3', 'search-pin-v4'])
    expect(pin).not.toBe('0///' + sha256Hex(stableJson([version, ...old])!));
  const malformed = run();
  malformed.observeStatus('audit', 'one', undefined, { af_coverage: { period: { queried: {} } } });
  expect(malformed.pin([row], 'b', 'p', args)).toBeUndefined();
});
