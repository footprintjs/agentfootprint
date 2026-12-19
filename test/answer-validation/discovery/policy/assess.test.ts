import { describe, expect, it } from 'vitest';
import {
  assessFinding,
  type FindingReceipt,
} from '../../../../src/answer-validation/discovery/policy/index.js';
import { absent, empty, measure, now, paired, read, request, west } from './fixture.js';

describe('requested and effective scope', () => {
  it.each(['requestId', 'scope', 'subject', 'metric', 'predicate', 'unit', 'revision'])(
    'rejects a different %s for a positive or a typed negative',
    (key) => {
      for (const original of [read, absent]) {
        expect(assessFinding(request, [{ ...original, [key]: 'other' }], now)).toEqual({
          status: 'unknown',
          reason: 'wrong-record',
          recovery: 'stop',
        });
      }
    },
  );

  it.each([
    { occurrence: '' },
    { occurrence: 'REDACTED' },
    { tool: ' ' },
    { window: { ...read.window, start: read.window.start + 1 } },
    { window: { ...read.window, end: read.window.end + 1 } },
    { window: { ...read.window, zone: 'unexpected' } },
    { window: null },
    { extra: true },
    { identity: 'other' },
    { outcome: 'pending' },
  ])('does not accept an invalid receipt %j', (changes) => {
    expect(assessFinding(request, [{ ...read, ...changes } as FindingReceipt], now).status).toBe(
      'unknown',
    );
  });

  it('rejects repeated scopes, reused occurrences and missing indices', () => {
    const sparse = [absent];
    sparse.length = 2;
    for (const receipts of [
      [read, { ...west, scope: read.scope }],
      [read, { ...west, occurrence: read.occurrence }],
      sparse,
    ]) {
      expect(assessFinding(paired, receipts, now)).toEqual({
        status: 'unknown',
        reason: 'wrong-record',
        recovery: 'stop',
      });
    }
  });

  it('does not expose details or ask for recovery from a denied read', () => {
    expect(
      assessFinding(request, [{ ...read, authorized: false, identity: 'ambiguous' }], now),
    ).toEqual({
      status: 'unknown',
      reason: 'unavailable',
      recovery: 'stop',
      scope: 'east',
    });
  });

  it.each([
    ['ambiguous', 'ask'],
    ['unresolved', 'resolve-identity'],
  ] as const)('identity %s proposes %s', (identity, recovery) => {
    expect(assessFinding(request, [{ ...empty, identity }], now)).toMatchObject({
      status: 'unknown',
      recovery,
      scope: 'east',
    });
  });

  it('only a recorded transient failure proposes the same read again', () => {
    const failed = { ...empty, outcome: 'failed' } as const;
    expect(assessFinding(paired, [failed], now)).toMatchObject({
      status: 'unknown',
      reason: 'read-failed',
      recovery: 'stop',
    });
    expect(assessFinding(paired, [{ ...failed, transient: true }], now)).toEqual({
      status: 'unknown',
      reason: 'transient-failure',
      recovery: 'retry-same-scope',
      scope: 'east',
    });
    expect(assessFinding(request, [{ ...absent, transient: true }], now).status).toBe('unknown');
  });
});

describe('source freshness and coverage', () => {
  it('accepts the exact threshold, rejects stale, future, and absent clocks', () => {
    const { observedAt, ...undated } = read;
    expect(assessFinding(request, [read], now).status).toBe('found');
    expect(assessFinding(request, [read], now + 1)).toMatchObject({
      status: 'unknown',
      reason: 'stale-reading',
      recovery: 'refresh',
    });
    expect(assessFinding(request, [{ ...read, observedAt: now + 1 }], now).reason).toBe(
      'freshness-unverified',
    );
    expect(assessFinding(request, [undated], now).reason).toBe('freshness-unverified');
    expect(assessFinding(request, [read], Number.NaN).status).toBe('unknown');
    const { maxAgeMs, ...historical } = request;
    expect(assessFinding(historical, [undated], now).status).toBe('found');
    expect(observedAt).toBe(now - (maxAgeMs ?? 0));
  });

  it('distinguishes a conflict from an unchecked conflict', () => {
    const { conflict, ...unchecked } = read;
    expect(conflict).toBe(false);
    expect(assessFinding(request, [unchecked], now).reason).toBe('conflict-unchecked');
    expect(assessFinding(request, [{ ...read, conflict: true }], now).reason).toBe(
      'conflicting-evidence',
    );
  });

  it.each([
    { examined: -1 },
    { matches: -1 },
    { usable: -1 },
    { usable: 97 },
    { examined: 95 },
    { matches: 97 },
    { matches: 0.5 },
    { usable: null },
    { matches: '96' },
    { examined: Number.MAX_SAFE_INTEGER + 1 },
  ])('never promotes invalid counts %j', (counts) => {
    expect(assessFinding(request, [{ ...read, ...counts } as FindingReceipt], now)).toMatchObject({
      status: 'unknown',
      reason: 'unmeasured',
    });
  });

  it('keeps missing counts unknown', () => {
    for (const key of ['examined', 'matches', 'usable'] as const) {
      const missing = { ...absent };
      delete missing[key];
      expect(assessFinding(request, [missing], now).reason).toBe('unmeasured');
    }
  });

  it('preserves positive matches without turning an omitted usable count into zero', () => {
    const { usable, ...observedOnly } = read;
    expect(usable).toBe(96);
    expect(assessFinding(measure, [observedOnly], now)).toMatchObject({
      status: 'partial',
      reason: 'missing-calculation-inputs',
      recovery: 'find-inputs',
    });
    expect(assessFinding(request, [observedOnly], now).status).toBe('found');
  });

  it('one match establishes existence while a gap prevents a complete measurement', () => {
    const gapped = { ...read, examined: 95, matches: 95, usable: 95, gaps: true };
    expect(assessFinding(request, [gapped], now)).toMatchObject({
      status: 'found',
      recovery: 'stop',
    });
    expect(assessFinding(measure, [gapped], now)).toMatchObject({
      status: 'partial',
      reason: 'incomplete-coverage',
      recovery: 'read-missing-portion',
    });
  });

  it('preserves matching observations with missing calculation inputs', () => {
    for (const usable of [0, 95]) {
      const incomplete = { ...read, usable };
      expect(assessFinding(measure, [incomplete], now)).toEqual({
        status: 'partial',
        reason: 'missing-calculation-inputs',
        recovery: 'find-inputs',
        scope: 'east',
      });
      expect(assessFinding(request, [incomplete], now).status).toBe('found');
      expect(incomplete.matches).toBe(96);
    }
  });

  it('requires every measurement source and preserves the sound portion', () => {
    const all = { ...measure, scopes: paired.scopes };
    expect(assessFinding(all, [read], now)).toEqual({
      status: 'partial',
      reason: 'unchecked-scope',
      recovery: 'next-scope',
      scope: 'west',
    });
    expect(assessFinding(all, [read, { ...west, conflict: true }], now).status).toBe('partial');
    expect(assessFinding(all, [read, west], now)).toEqual({
      status: 'found',
      reason: 'check-measurement',
      recovery: 'stop',
    });
  });
});
