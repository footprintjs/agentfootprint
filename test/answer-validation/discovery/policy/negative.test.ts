import { describe, expect, it } from 'vitest';
import {
  assessFinding,
  type FindingReceipt,
} from '../../../../src/answer-validation/discovery/policy/index.js';
import {
  absent,
  absentWest,
  empty,
  measure,
  negative,
  now,
  paired,
  read,
  request,
  west,
} from './fixture.js';

describe('absence stays bound to each search occurrence', () => {
  it('requires the actual typed negative checker row even when all counts are zero', () => {
    expect(absent.negative.code).toBe('established');
    expect(assessFinding(request, [absent], now).status).toBe('absent-in-scope');
    expect(assessFinding(request, [{ ...absent, examined: 0 }], now).status).toBe(
      'absent-in-scope',
    );
    const incomplete = negative('c1', false);
    expect(incomplete.code).toBe('record-incomplete');
    // A typed `none` can hold for only the searched subset. The whole requirement still needs coverage.
    const limited = negative('c1', true, false);
    expect(limited.code).toBe('established');
    expect(
      assessFinding(request, [{ ...empty, complete: false, negative: limited }], now).reason,
    ).toBe('incomplete-coverage');
    for (const receipt of [empty, { ...empty, examined: 0 }, { ...empty, negative: incomplete }]) {
      expect(assessFinding(request, [receipt], now)).toMatchObject({
        status: 'unknown',
        reason: 'no-verified-match',
        recovery: 'stop',
      });
    }
    expect(assessFinding(measure, [absent], now).status).toBe('unknown');
  });

  it('one direct match suffices, but each required scope needs its own negative', () => {
    expect(assessFinding(paired, [], now).status).toBe('unknown');
    for (const first of [empty, absent]) {
      expect(assessFinding(paired, [first], now)).toEqual({
        status: 'unknown',
        reason: 'unchecked-scope',
        recovery: 'next-scope',
        scope: 'west',
      });
      expect(assessFinding(paired, [first, west], now).status).toBe('found');
    }
    expect(assessFinding(paired, [empty, absentWest], now).status).toBe('unknown');
    expect(assessFinding(paired, [absent, absentWest], now)).toEqual({
      status: 'absent-in-scope',
      reason: 'established',
      recovery: 'stop',
    });
    expect(assessFinding(paired, [read], now)).toMatchObject({ status: 'found', recovery: 'stop' });
    expect(assessFinding(request, [west], now).status).toBe('unknown');
  });

  it('does not allow a scoped negative to hide a matching row', () => {
    expect(assessFinding(request, [{ ...read, negative: absent.negative }], now)).toMatchObject({
      status: 'unknown',
      reason: 'conflicting-evidence',
    });
  });

  it.each([
    { authorized: false },
    { transient: 'true' },
    { transient: 0 },
    { complete: 'true' },
    { gaps: 0 },
    { conflict: null },
    { complete: false },
    { gaps: true },
    { conflict: true },
    { outcome: 'failed' },
    { observedAt: now - 1001 },
    { identity: 'ambiguous' },
    { negative: absentWest.negative },
    { tool: 'other' },
    { negative: 'established' },
  ])('one incomplete or inconsistent read %j prevents an exhaustive negative', (change) => {
    const altered = { ...absent, ...change } as FindingReceipt;
    expect(assessFinding(paired, [altered, absentWest], now).status).toBe('unknown');
  });

  it.each([
    { kind: 'complete' },
    { extra: 'unchecked claim' },
    { notes: ['missing-input'] },
    { code: 'search-incomplete' },
    { disposition: 'checked-fail' },
    { staleSince: { turn: 1 } },
    { tools: [absent.tool, 'other'] },
    { results: [absent.occurrence, west.occurrence] },
    { tools: [] },
    { results: [] },
    { id: 'other' },
    { index: 1 },
    { path: 'other[0]' },
  ])('requires a single matching negative check, rejects %j', (change) => {
    const altered = { ...absent, negative: { ...absent.negative, ...change } } as FindingReceipt;
    expect(assessFinding(request, [altered], now).status).toBe('unknown');
  });

  it('a provider call id cannot replace the canonical result identity', () => {
    const altered = {
      ...absent,
      occurrence: 'provider-id',
      negative: { ...absent.negative, results: ['provider-id'] },
    };
    expect(assessFinding(request, [altered], now).status).toBe('unknown');
  });

  it('replays by scope with no dependence on receipt arrival order', () => {
    for (const first of [read, empty, absent]) {
      const original = assessFinding(paired, [first, absentWest], now);
      const snapshot = JSON.stringify([absentWest, first]);
      expect(assessFinding(paired, JSON.parse(snapshot), now)).toEqual(original);
    }
  });
});
