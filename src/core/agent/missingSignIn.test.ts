import { inspect } from 'node:util';

import type { TypedScope } from 'footprintjs';
import { describe, expect, it } from 'vitest';

import { CredentialConsentRequiredError } from '../../identity/CredentialConsentRequiredError.js';
import { closeParentRun, openParentRun, signInLinksOf } from '../memberRun.js';
import { errorForCaller } from '../signInErrorLink.js';
import { terminalErrorOf } from '../terminalVerdict.js';
import {
  endsWithoutAnswer,
  firstMissingSignIn,
  missingSignInError,
  missingSignInVerdict,
  noteMissingSignIn,
  signInErrorIn,
  signInIsOver,
  signInIsMissing,
} from './missingSignIn.js';
import { createAgentRunValues } from './runValues.js';
import type { AgentState } from './types.js';

const LINK = 'https://bank.example/authorize?state=SECRET';
const bankCall = { service: 'bank', tool: 'look_up', iteration: 1 };
const shopCall = { service: 'shop', tool: 'pay', iteration: 2 };
const bank = { id: 'one', ...bankCall };
const shop = { id: 'two', ...shopCall };
/** What the provider said for sign-in number `n`. */
const signIn = (n = 1) => ({ authorizationUrl: `${LINK}_${n}`, sessionId: `SECRET-s${n}` });

const scopeOf = (state: Partial<AgentState> = {}) => ({ ...state } as TypedScope<AgentState>);
const runOf = (own = false) => ({
  own,
  context: {} as never,
  value: createAgentRunValues({ window: false, answerLayer: false }),
});

describe('the fact is state, the link is not', () => {
  it('notes who misses a sign-in for what, and keeps the link beside the run', () => {
    const [scope, run] = [scopeOf(), runOf(true)];
    expect(signInIsMissing(scope)).toBe(false);
    noteMissingSignIn(scope, run, { ...bankCall, ...signIn() });
    expect(signInIsMissing(scope)).toBe(true);
    expect(scope).toEqual({ missingSignIns: [{ id: expect.any(String), ...bankCall }] });
    expect(JSON.stringify(scope)).not.toContain('SECRET');
    expect(missingSignInError(firstMissingSignIn(scope)!, run.value.signInLinks)).toMatchObject({
      ...bankCall,
      ...signIn(),
    });
  });

  it('a member keeps the link beside the run of its composition, and it ends with that run', () => {
    const memberRun = openParentRun('run-1', undefined, 'test');
    const [scope, run] = [scopeOf({ memberRun }), runOf()];
    noteMissingSignIn(scope, run, { ...bankCall, ...signIn() });
    expect(run.value.signInLinks.size).toBe(0);
    expect(JSON.stringify(scope)).not.toContain('SECRET');
    const verdict = missingSignInVerdict(scope)!;
    expect(verdict).toEqual({
      kind: 'sign-in-missing',
      missing: firstMissingSignIn(scope),
      run: memberRun.link,
    });
    // A verdict crosses a mount as a copy. The composition raises its error in its chart, so that one shows no link.
    const unknown = { authorizationUrl: '', sessionId: '' };
    const raised = terminalErrorOf(structuredClone(verdict));
    expect(raised).toMatchObject({ ...bankCall, ...unknown });
    closeParentRun(memberRun);
    expect(signInLinksOf(memberRun.link)).toBeUndefined();
    expect(errorForCaller(raised)).toMatchObject({ ...bankCall, ...signIn() });
    expect(raised).toMatchObject(unknown);
    expect(terminalErrorOf(verdict)).toMatchObject({ ...bankCall, ...unknown });
  });

  it('two members that miss one service each keep their own link, also when the provider names no session', () => {
    const memberRun = openParentRun('run-1', undefined, 'test');
    const [one, two] = [scopeOf({ memberRun }), scopeOf({ memberRun })];
    const unnamed = (n: number) => ({ ...signIn(n), sessionId: '' });
    noteMissingSignIn(one, runOf(), { ...bankCall, ...unnamed(1) });
    noteMissingSignIn(two, runOf(), { ...bankCall, ...unnamed(2) });
    const errorOf = (scope: TypedScope<AgentState>) =>
      errorForCaller(terminalErrorOf(missingSignInVerdict(scope)!));
    expect(errorOf(one)).toMatchObject(unnamed(1));
    expect(errorOf(two)).toMatchObject(unnamed(2));
    closeParentRun(memberRun);
  });
});

describe('which sign-ins are missing', () => {
  it('the latest call of a service stands for it, in its first place', () => {
    const [scope, run] = [scopeOf(), runOf(true)];
    noteMissingSignIn(scope, run, { ...bankCall, ...signIn(1) });
    noteMissingSignIn(scope, run, { ...shopCall, ...signIn(2) });
    noteMissingSignIn(scope, run, { ...bankCall, iteration: 3, ...signIn(3) });
    expect(scope.missingSignIns).toMatchObject([{ ...bankCall, iteration: 3 }, shopCall]);
    expect(missingSignInError(firstMissingSignIn(scope)!, run.value.signInLinks)).toMatchObject(
      signIn(3),
    );
  });

  it('a sign-in that is over takes only its own service off', () => {
    const scope = scopeOf({ missingSignIns: [bank, shop] });
    signInIsOver(scope, runOf(), 'bank');
    expect(scope.missingSignIns).toEqual([shop]);
    signInIsOver(scope, runOf(), 'shop');
    expect(signInIsMissing(scope)).toBe(false);
    expect(missingSignInVerdict(scope)).toBeUndefined();
  });

  it('writes nothing in a turn that never missed one', () => {
    const scope = scopeOf();
    signInIsOver(scope, runOf(), 'bank');
    expect(scope).toEqual({});
    expect(missingSignInVerdict(scope)).toBeUndefined();
  });

  it('a run that can crash keeps the same list beside the state', () => {
    const [scope, run] = [scopeOf(), runOf(true)];
    const tracker = { runId: 'r', originalInput: { message: '' }, history: [], lastCompletedIteration: 0 }; // prettier-ignore
    run.value.checkpointTracker = tracker;
    noteMissingSignIn(scope, run, { ...bankCall, ...signIn(1) });
    noteMissingSignIn(scope, run, { ...shopCall, ...signIn(2) });
    expect(tracker).toMatchObject({ missingSignIns: { now: scope.missingSignIns, saved: [] } });
    expect(JSON.stringify(tracker)).not.toContain('SECRET');
    signInIsOver(scope, run, 'bank');
    expect(tracker).toMatchObject({ missingSignIns: { now: scope.missingSignIns, saved: [] } });
    expect(scope.missingSignIns).toMatchObject([shopCall]);
  });
});

describe('how the last stage ends', () => {
  const missingSignIns = [bank];

  it('hands the answer over when no sign-in is missing', () => {
    expect(endsWithoutAnswer(scopeOf(), runOf())).toBe(false);
    expect(endsWithoutAnswer(scopeOf({ missingSignIns: [] }), runOf())).toBe(false);
  });

  it('leaves an agent that runs by itself to its own boundary', () => {
    expect(endsWithoutAnswer(scopeOf({ missingSignIns }), runOf(true))).toBe(false);
  });

  it('hands no answer over in a composition, which reads the verdict', () => {
    const memberRun = { link: 'a-link', runId: 'run-1' };
    expect(endsWithoutAnswer(scopeOf({ missingSignIns, memberRun }), runOf())).toBe(true);
  });

  it('throws in a chart that no composition mounted: nobody there reads a verdict', () => {
    const memberRun = { link: '', runId: 'run-1' };
    for (const scope of [scopeOf({ missingSignIns }), scopeOf({ missingSignIns, memberRun })])
      expect(() => endsWithoutAnswer(scope, runOf())).toThrow(CredentialConsentRequiredError);
  });
});

describe('the error', () => {
  const error = missingSignInError(bank, new Map([[bank.id, signIn()]]));

  it('shows neither the link nor the session id when it is printed, copied or turned into JSON', () => {
    expect(error).toMatchObject(signIn());
    const shown = [inspect(error, { depth: 9 }), String(error), error.stack, JSON.stringify(error)];
    expect([...shown, JSON.stringify({ ...error })].join()).not.toContain('SECRET');
  });

  it('is found in the error of a composition that reports it, however deep, and in no other', () => {
    const report = new Error('a flow failed', { cause: new Error('a branch', { cause: error }) });
    expect(signInErrorIn(error)).toBe(error);
    expect(signInErrorIn(report)).toBe(error);
    const circle = new Error('a circle');
    circle.cause = circle;
    const refuses = Object.defineProperty(new Error('refuses'), 'cause', {
      get: () => {
        throw new Error('no');
      },
    });
    for (const other of [undefined, 'text', new Error('down'), circle, refuses, { cause: error }])
      expect(signInErrorIn(other)).toBeUndefined();
  });
});
