import { describe, expect, it } from 'vitest';
import {
  assessFinding,
  chooseFinder,
  type FinderSpec,
  type FindingRequest,
} from '../../../../src/answer-validation/discovery/policy/index.js';
import { finder, now, paired, read, request } from './fixture.js';

describe('trusted finder selection', () => {
  it('uses host priority among exact versions and does not change the catalog', () => {
    const slower = { ...finder, priority: -1, id: 'slow' };
    const catalog = [slower, finder, { ...slower, id: 'last' }];
    const selected = chooseFinder({ ...request, origin: 'user-confirmed' }, catalog);
    expect(selected).toEqual({ kind: 'selected', finder, reason: 'exact-match' });
    if (selected.kind !== 'selected') throw new Error('Expected a selected finder');
    expect(selected.finder).not.toBe(finder);
    expect(Object.isFrozen(selected.finder.scopes)).toBe(true);
    expect(Object.isFrozen(finder)).toBe(false);
    expect(chooseFinder(request, [...catalog].reverse())).toEqual(selected);
  });

  it('matches the full set of scopes while leaving search order to the request', () => {
    const reverse = { ...finder, scopes: [...paired.scopes].reverse() };
    expect(chooseFinder(paired, [reverse]).kind).toBe('selected');
    expect(chooseFinder(request, [reverse]).reason).toBe('missing-finder');
    expect(chooseFinder(paired, [finder]).reason).toBe('missing-finder');
  });

  it('abstains on missing and tied top priorities in either order', () => {
    const other = { ...finder, id: 'other' };
    expect(chooseFinder(request, []).reason).toBe('missing-finder');
    for (const catalog of [
      [finder, other],
      [other, finder],
    ]) {
      expect(chooseFinder(request, catalog).reason).toBe('ambiguous-finder');
    }
  });

  it.each(['task', 'version', 'revision', 'metric', 'predicate', 'unit', 'intent'])(
    'rejects a high priority finder for another %s',
    (key) => {
      const wrong = {
        ...finder,
        [key]: key === 'intent' ? 'measurement' : 'other',
        id: 'wrong',
        priority: 100,
      };
      expect(chooseFinder(request, [wrong]).reason).toBe('missing-finder');
      expect(chooseFinder(request, [wrong, finder])).toMatchObject({ finder });
    },
  );

  it('asks for confirmation before finding or assessing a model proposal', () => {
    const untrusted = { ...request, origin: 'model-proposed' } as const;
    expect(chooseFinder(untrusted, [finder]).reason).toBe('confirm-request');
    expect(assessFinding(untrusted, [read], now)).toEqual({
      status: 'unknown',
      reason: 'confirm-request',
      recovery: 'ask',
    });
  });

  const holes = ['east'];
  holes.length = 2;
  it.each([
    { id: '' },
    { origin: 'other' },
    { subject: ' ' },
    { revision: 'REDACTED' },
    { scopes: [] },
    { scopes: ['east', 'east'] },
    { scopes: holes },
    { scopes: Array(1) },
    { scopes: ['east', ''] },
    { scopes: ['[REDACTED]'] },
    { maxAgeMs: -1 },
    { maxAgeMs: Infinity },
    { maxAgeMs: 1.5 },
    { window: { start: now, end: now } },
    { window: { start: 1.1, end: now } },
    { window: { start: now, end: now - 1 } },
    { window: { ...request.window, inclusive: true } },
    { intent: 'unsupported' },
    { extra: 'obligation' },
  ])('invalid request %j never activates a route', (changes) => {
    const invalid = { ...request, ...changes } as FindingRequest;
    expect(chooseFinder(invalid, [finder]).reason).toBe('invalid-request');
    expect(assessFinding(invalid, [read], now).status).toBe('unknown');
  });

  it.each([
    [finder, finder],
    [{ ...finder, tool: '' }],
    [{ ...finder, priority: 0.5 }],
    [{ ...finder, scopes: holes }],
    [{ ...finder, scopes: ['east', 'east'] }],
    [{ ...finder, priority: Number.MAX_SAFE_INTEGER + 1 }],
    [{ ...finder, version: '' }],
  ])('refuses a malformed catalog', (...items) => {
    expect(chooseFinder(request, items as FinderSpec[]).reason).toBe('invalid-catalog');
  });

  it('does not execute an accessor in a request or catalog', () => {
    let called = false;
    const inaccessible = {
      get scopes() {
        called = true;
        return request.scopes;
      },
    };
    Object.defineProperty(inaccessible, 'id', { value: 'test' });
    expect(chooseFinder(inaccessible as FindingRequest, [finder]).reason).toBe('invalid-request');
    const catalog = Object.defineProperty([finder], '0', {
      get() {
        called = true;
        return finder;
      },
    });
    expect(chooseFinder(request, catalog).reason).toBe('invalid-catalog');
    expect(called).toBe(false);
  });
});
