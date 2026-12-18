/**
 * The header's view: a line is pending from the moment it is written until its light lands, then written; the window
 * keeps the newest lines and counts the older ones; open shows them all; a tick shows only once the check reads it.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ledgerView, signatureOf, type Tick } from './ledgerView';
import type { Moment } from './timing';

const m = (up: number, commit: number, land: number, step = 's'): Moment => ({ up, commit, land, step });
const moments = [m(1, 2, 2.1), m(1.5, 2, 2.15), m(3, 4, 4.1, 't'), m(3.2, 4, 4.15, 't'), m(5, 6, 6.1, 'u')];
const none: (Tick | undefined)[] = moments.map(() => undefined);

test('nothing shows before the first line is written', () => {
  const view = ledgerView(moments, none, 0.5, 4, false);
  assert.deepEqual(view, { lines: [], older: 0, newer: 0, total: 0 });
});

test('a line is pending from its writing until its light lands, then written', () => {
  assert.equal(ledgerView(moments, none, 1.2, 4, false).lines[0]!.state, 'pending');
  assert.equal(ledgerView(moments, none, 2.05, 4, false).lines[0]!.state, 'pending');
  const landed = ledgerView(moments, none, 2.1, 4, false).lines[0]!;
  assert.equal(landed.state, 'written');
  assert.equal(landed.fresh, true);
  assert.equal(ledgerView(moments, none, 2.9, 4, false).lines[0]!.fresh, false);
});

test('the window keeps the newest lines in order and counts the older ones', () => {
  const view = ledgerView(moments, none, 5.5, 2, false);
  assert.deepEqual(view.lines.map((l) => l.i), [3, 4]);
  assert.equal(view.older, 3);
  assert.equal(view.total, 5);
  const one = ledgerView(moments, none, 5.5, 0, false);
  assert.deepEqual(one.lines.map((l) => l.i), [4], 'a window holds at least one line');
});

test('open shows every line on the record so far, none older', () => {
  const view = ledgerView(moments, none, 3.1, 1, true);
  assert.deepEqual(view.lines.map((l) => l.i), [0, 1, 2]);
  assert.equal(view.older, 0);
});

test('a tick shows only once the check reads the line, and the line is lit while it reads', () => {
  const ticks: (Tick | undefined)[] = [undefined, undefined, undefined, { at: 7, mark: 'pass' }, undefined];
  const before = ledgerView(moments, ticks, 6.9, 4, false).lines.find((l) => l.i === 3)!;
  assert.equal(before.ticked, null);
  assert.equal(before.reading, false);
  const reading = ledgerView(moments, ticks, 6.99, 4, false).lines.find((l) => l.i === 3)!;
  assert.equal(reading.reading, true);
  assert.equal(reading.ticked, null);
  const after = ledgerView(moments, ticks, 7.2, 4, false).lines.find((l) => l.i === 3)!;
  assert.equal(after.ticked, 'pass');
  assert.equal(after.reading, false);
});

test('the signature changes exactly when what the header draws changes', () => {
  const a = signatureOf(ledgerView(moments, none, 1.2, 4, false), false);
  assert.equal(signatureOf(ledgerView(moments, none, 1.3, 4, false), false), a);
  assert.notEqual(signatureOf(ledgerView(moments, none, 1.6, 4, false), false), a);
  assert.notEqual(signatureOf(ledgerView(moments, none, 1.2, 4, true), true), a);
});

test('the window moves up to keep the line the check is reading, and counts the lines below it', () => {
  const view = ledgerView(moments, none, 5.5, 2, false, 1);
  assert.deepEqual(view.lines.map((l) => l.i), [1, 2]);
  assert.equal(view.older, 1);
  assert.equal(view.newer, 2);
  const newest = ledgerView(moments, none, 5.5, 2, false, 4);
  assert.deepEqual(newest.lines.map((l) => l.i), [3, 4], 'a focus already in the newest window leaves it where it is');
  const unwritten = ledgerView(moments, none, 1.2, 2, false, 4);
  assert.deepEqual(unwritten.lines.map((l) => l.i), [0], 'a focus not yet on the record does not move the window');
});
