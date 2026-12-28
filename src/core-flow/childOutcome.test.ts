import { describe, expect, it } from 'vitest';

import { CredentialConsentRequiredError } from '../identity/CredentialConsentRequiredError.js';
import type { TerminalVerdict } from '../core/terminalVerdict.js';
import { failedChildren, landVerdict, lostAReason, recallSignIns } from './childOutcome.js';

const missing = { id: 'one', service: 'bank', tool: 'look_up', iteration: 1 };
const signIn: TerminalVerdict = { kind: 'sign-in-missing', missing, run: 'gone' };
const denied = {
  kind: 'message-denied',
  denial: { reason: 'HIDDEN' },
} as never as TerminalVerdict;

const scopeOf = (state: Readonly<Record<string, unknown>>) => {
  const reads: string[] = [];
  return { reads, $getValue: (key: string) => (reads.push(key), state[key]) };
};
const recall = (scope: ReturnType<typeof scopeOf>, ids: readonly string[], errors = new Map()) => {
  recallSignIns(scope, ids, errors, (into, id, error) => void into.set(id, error));
  return errors;
};

describe('what a refused child leaves on the state of a Parallel or a graph()', () => {
  it('a missing sign-in, which the error names again after a pause', () => {
    const errors = recall(scopeOf(structuredClone(landVerdict('a', signIn))), ['a', 'b']);
    expect([...errors.keys()]).toEqual(['a']);
    expect(errors.get('a')).toBeInstanceOf(CredentialConsentRequiredError);
    expect(errors.get('a')).toMatchObject({
      service: 'bank',
      tool: 'look_up',
      authorizationUrl: '',
    });
  });

  it('the kind of any other verdict, and never its text, which the app can hide in its record', () => {
    expect(landVerdict('a', denied)).toEqual({ childRefusals: { a: 'message-denied' } });
  });

  it('is read only for a failed child whose error is unknown', () => {
    const scope = scopeOf(landVerdict('a', signIn));
    const known = new Map([['a', new Error('the first one')]]);
    expect(recall(scope, ['a'], known).get('a')?.message).toBe('the first one');
    expect(recall(scope, []).size).toBe(0);
    expect(scope.reads).toEqual([]);
  });

  it('finds nothing in a state without it, also for a child named like a built-in', () => {
    expect(recall(scopeOf({}), ['a']).size).toBe(0);
    expect(recall(scopeOf(landVerdict('a', signIn)), ['constructor']).size).toBe(0);
  });
});

describe('the report of failed children', () => {
  const known = new Map([['a', { raw: new Error('down') }]]);

  it('reads what the refused children left first, so the engine knows whether to hide it', () => {
    const scope = scopeOf(landVerdict('a', denied));
    failedChildren(scope, 'a failed', ['a'], known);
    expect(scope.reads).toEqual(['childRefusals']);
  });

  it('says when nobody knows why a child failed, also deep in another report', () => {
    const lost = failedChildren(scopeOf({}), 'b failed', ['a', 'b'], known);
    const outer = failedChildren(
      scopeOf({}),
      'the flow failed',
      ['inner'],
      new Map([['inner', { raw: lost }]]),
    );
    for (const report of [lost, outer]) expect(lostAReason(report)).toBe(true);
    for (const other of [
      failedChildren(scopeOf({}), 'a failed', ['a'], known),
      new Error('x'),
      undefined,
    ])
      expect(lostAReason(other)).toBe(false);
  });
});
