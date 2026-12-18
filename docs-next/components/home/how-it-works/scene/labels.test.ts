/**
 * A line the check does not read says why: the check's own decisions (the Final step's log) say so, and every other
 * unread line is plainly "not read by the check". A line the check reads carries no mark.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { HowItWorksData } from '../types';
import { UNREAD, unreadMarkOf } from './labels';

const data = JSON.parse(readFileSync(new URL('../runs.json', import.meta.url), 'utf8')) as HowItWorksData;
const entries = Object.values(data.runs).flatMap((run) => run.entries);

test('the check’s own decisions are marked as its own, not as lines it skipped', () => {
  const own = entries.filter((entry) => entry.log === 'final');
  assert.ok(own.length > 0, 'a run records the check’s own decisions');
  for (const entry of own) {
    assert.equal(entry.key, 'standVerifierDecision');
    assert.equal(unreadMarkOf(entry), UNREAD.own, entry.id);
  }
});

test('every other unread line is plainly not read, and a read line has no mark', () => {
  for (const entry of entries.filter((e) => e.log === 'run')) assert.equal(unreadMarkOf(entry), entry.read ? undefined : UNREAD.other, entry.id);
  const pin = entries.find((entry) => entry.key === 'verificationPlanPin');
  assert.ok(pin && !pin.read && unreadMarkOf(pin) === UNREAD.other, 'the plan’s digest is not read by the check');
});
