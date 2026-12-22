import { describe, expect, it } from 'vitest';
import type { FindingPlan, FindingReceipt, FindingRequest } from '../../../src/index.js';
import { absent, absentWest, read } from './policy/fixture.js';
import { fact, plugin, setup, source } from './strategies.fixture.js';

const two = ['east', 'west'];
const three = [...two, 'north'];
const eight = [...three, 'south', 'central', 'lake', 'hill', 'river'];
const none = [absent, absentWest];
const half = { ...absentWest, complete: false, gaps: true };
const failed = { ...read, outcome: 'failed' as const };
const one = { reads: 1, cost: 1, deadlineMs: Date.now() + 60_000 };

function search(
  scopes: string[],
  results: FindingReceipt[],
  options: Partial<FindingPlan> = {},
  origin: FindingRequest['origin'] = 'app',
) {
  const x = setup([], {
    requests: [{ ...fact, scopes, origin }],
    finders: [{ ...source, scopes }],
    recovery: ['next-scope', 'retry-same-scope', 'read-missing-portion'],
    ...options,
  });
  const dispatch = x.host.dispatch;
  x.host.dispatch = async (attempt, grant) => {
    await dispatch(attempt, grant);
    const row = results[x.calls.length - 1];
    return {
      inputId: grant.inputId,
      resultId: row.occurrence,
      receipt: { ...row, scope: attempt.scope, observedAt: Date.now() },
    };
  };
  return x;
}

describe.each([
  { title: 'one empty place', scopes: ['east'], results: none, reads: 1, reason: 'established' },
  { title: 'two empty places', scopes: two, results: none, reads: 2, reason: 'established' },
  {
    title: 'no recovery',
    scopes: two,
    results: none,
    reads: 1,
    reason: 'unchecked-scope',
    options: { recovery: [] },
  },
  {
    title: 'budget for one',
    scopes: two,
    results: none,
    reads: 1,
    reason: 'unchecked-scope',
    options: { budget: one },
  },
  {
    title: 'second read partial',
    scopes: two,
    results: [absent, half],
    reads: 2,
    reason: 'incomplete-coverage',
  },
  {
    title: 'second read failed',
    scopes: two,
    results: [absent, { ...failed, occurrence: absentWest.occurrence }],
    reads: 2,
    reason: 'read-failed',
  },
  {
    title: 'three empty places',
    scopes: three,
    results: [...none, absent],
    reads: 2,
    reason: 'unchecked-scope',
  },
  {
    title: 'only match in third',
    scopes: three,
    results: [...none, read],
    reads: 2,
    reason: 'unchecked-scope',
  },
  {
    title: 'eight empty places',
    scopes: eight,
    results: [...none, ...Array<FindingReceipt>(6).fill(absent)],
    reads: 2,
    reason: 'unchecked-scope',
  },
])('$title', ({ scopes, results, reads, reason, options }) => {
  it('keeps the two-read ceiling and requires complete negative evidence in every place', async () => {
    const x = search(scopes, results, options);
    const report = await x.run();
    expect(x.calls.map((call) => call.scope)).toEqual(scopes.slice(0, reads));
    expect(report.reads).toBe(reads);
    expect(report.fields[0]).toMatchObject({
      status: reason === 'established' ? 'absent-in-scope' : 'unknown',
      reason,
    });
  });
  it('names the places read, the places skipped and the reason’s scope', async () => {
    const {
      fields: [field],
    } = await search(scopes, results, options).run();
    expect(field.readScopes).toEqual(scopes.slice(0, reads));
    expect(field.unreadScopes).toEqual(scopes.slice(reads));
    expect(field.gapScope).toBe(
      reason === 'unchecked-scope' ? scopes[reads] : reason === 'established' ? undefined : 'west',
    );
    expect(field.unconfirmedScope).toBeUndefined();
  });
});

it('reports the actual alternate read rather than a proposed next step', async () => {
  const { fields } = await setup([plugin]).run();
  expect(fields[0]).toMatchObject({
    status: 'found',
    readScopes: ['east', 'north'],
    unreadScopes: ['west'],
  });
});

it('counts one place once when a retry succeeds', async () => {
  const { fields } = await search(two, [
    { ...failed, transient: true },
    { ...read, occurrence: absentWest.occurrence },
  ]).run();
  expect(fields[0]).toMatchObject({
    status: 'found',
    readScopes: ['east'],
    unreadScopes: ['west'],
  });
});

it('reports an undispatched confirmed request even with no read budget', async () => {
  const { fields } = await search(
    two,
    none,
    { budget: { ...one, reads: 0 } },
    'user-confirmed',
  ).run();
  expect(fields[0]).toMatchObject({ reason: 'budget', readScopes: [], unreadScopes: two });
});

it('never promotes a proposed or catalog-only name to a display label', async () => {
  const proposed = await search(['untrusted'], none, {}, 'model-proposed').run();
  const other = await search(two, none, { finders: [{ ...source, scopes: ['unrelated'] }] }).run();
  expect(JSON.stringify(proposed.fields)).not.toContain('untrusted');
  expect(JSON.stringify(other.fields)).not.toContain('unrelated');
  expect(proposed.fields[0]).toMatchObject({
    reason: 'confirm-request',
    readScopes: [],
    unreadScopes: [],
  });
  expect(other.fields[0]).toMatchObject({
    reason: 'missing-finder',
    readScopes: [],
    unreadScopes: two,
  });
});

it('distinguishes an attempted dispatch with unknown execution from a place never reached', async () => {
  const x = search(three, none);
  const dispatch = x.host.dispatch;
  x.host.dispatch = async (attempt, grant) => {
    if (attempt.scope === 'west') throw Error('private driver detail');
    return dispatch(attempt, grant);
  };
  const { fields } = await x.run();
  expect(fields[0]).toMatchObject({
    readScopes: ['east'],
    unreadScopes: ['north'],
    unconfirmedScope: 'west',
    stopped: 'read-error',
  });
  expect(JSON.stringify(fields)).not.toContain('private');
});

it('withholds the names with all other evidence on revoked access or a foreign result', async () => {
  const revoked = search(two, none);
  revoked.host.canUse = ({ scope }) => scope !== 'east' || revoked.calls.length < 2;
  const foreign = search(two, none);
  const dispatch = foreign.host.dispatch;
  foreign.host.dispatch = async (attempt, grant) => {
    const actual = await dispatch(attempt, grant);
    return { ...actual, receipt: { ...actual.receipt, scope: 'unrequested' } };
  };
  for (const x of [revoked, foreign, search(three, none, { delivery: 'strict' })]) {
    expect(await x.run()).toMatchObject({ delivery: 'withheld', fields: [], proofs: [] });
  }
});

it('reports the affected place when a replacement covers fewer records', async () => {
  const x = search(two, [
    { ...absent, complete: false, gaps: true },
    { ...absentWest, examined: 1 },
  ]);
  const { fields } = await x.run();
  expect(fields[0]).toMatchObject({
    status: 'unknown',
    reason: 'conflicting-evidence',
    readScopes: ['east'],
    unreadScopes: ['west'],
    gapScope: 'east',
  });
});

it('keeps a never-dispatched scope unread when the second authorization fails', async () => {
  const x = search(two, none);
  const authorize = x.host.authorize;
  let checks = 0;
  x.host.authorize = (read) =>
    read.scope === 'west' && ++checks === 2 ? undefined : authorize(read);
  const { fields, reads } = await x.run();
  expect(reads).toBe(1);
  expect(fields[0]).toMatchObject({
    stopped: 'denied',
    readScopes: ['east'],
    unreadScopes: ['west'],
  });
  expect(fields[0].unconfirmedScope).toBeUndefined();
});
