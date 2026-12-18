/**
 * The footnote under the record names everything the header leaves out: every key a run writes but does not show
 * falls in a group, every value the check also reads has words, and no group names a key the header shows.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FLAG_WORDS, OMITTED, heldNote, omittedOf, recordNote } from './omitted';
import type { HowItWorksData } from './types';

const data = JSON.parse(readFileSync(new URL('./runs.json', import.meta.url), 'utf8')) as HowItWorksData;
const runs = Object.values(data.runs);
const grouped = new Set(OMITTED.flatMap(([, keys]) => keys));

test('every key a run writes but the header does not show is in a group of the footnote', () => {
  for (const run of runs) for (const key of run.unshown) assert.ok(grouped.has(key), `run ${run.id}: ${key} is in no group`);
});

test('every value the check also reads has plain words', () => {
  for (const run of runs) for (const [key] of run.flags) assert.ok(FLAG_WORDS[key], `run ${run.id}: ${key} has no words`);
});

test('no key is in two groups, and no group names a key the header shows', () => {
  const all = OMITTED.flatMap(([, keys]) => keys);
  assert.equal(new Set(all).size, all.length, 'a key in two groups');
  for (const run of runs) for (const entry of run.entries) assert.ok(!grouped.has(entry.key), `run ${run.id}: ${entry.key} is shown and grouped`);
});

test('the footnote names the groups the run writes, and the values the check also reads', () => {
  for (const run of runs) {
    const note = recordNote(run);
    for (const words of omittedOf(run)) assert.ok(note.includes(words), `run ${run.id}: ${words}`);
    for (const [key] of run.flags) assert.ok(note.includes(FLAG_WORDS[key]!), `run ${run.id}: ${key}`);
    assert.match(note, /token counts/);
  }
});

test('the records section says the same held sentence the footnote starts with, and nothing when nothing is left out', () => {
  for (const run of runs) {
    assert.ok(heldNote(run).length > 0, `run ${run.id}: no held sentence`);
    assert.ok(recordNote(run).startsWith(heldNote(run)), `run ${run.id}`);
  }
  assert.equal(heldNote({ ...runs[0]!, unshown: [] }), '');
});

test('a group none of whose keys the run gave a value is not named', () => {
  const run = { ...runs[0]!, unshown: runs[0]!.unshown.filter((key) => key !== 'thinkingBlocks') };
  assert.ok(!recordNote(run).includes('thinking'));
  assert.ok(!omittedOf(run).includes('the model’s thinking'));
  const only = { ...runs[0]!, unshown: ['thinkingBlocks'] };
  assert.deepEqual(omittedOf(only), ['the model’s thinking']);
});
