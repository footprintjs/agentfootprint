import type { TypedScope } from 'footprintjs';
import { describe, expect, it } from 'vitest';

import { CredentialConsentRequiredError } from '../../identity/CredentialConsentRequiredError.js';
import { closeParentRun, openParentRun, signInLinksOf } from '../memberRun.js';
import { terminalErrorOf } from '../terminalVerdict.js';
import {
  endsWithoutAnswer,
  firstMissingSignIn,
  missingSignInError,
  missingSignInVerdict,
  noteMissingSignIn,
  signInIsDone,
  signInIsMissing,
} from './missingSignIn.js';
import { createAgentRunValues } from './runValues.js';
import type { AgentState } from './types.js';

const LINK = 'https://bank.example/authorize?state=SECRET';
const bank = { service: 'bank', sessionId: 's1', tool: 'look_up', iteration: 1 };
const shop = { service: 'shop', sessionId: 's2', tool: 'pay', iteration: 2 };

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
    noteMissingSignIn(scope, run, { ...bank, authorizationUrl: LINK });
    expect(signInIsMissing(scope)).toBe(true);
    expect(scope).toEqual({ missingSignIns: [bank] });
    expect(missingSignInError(firstMissingSignIn(scope)!, run.value.signInLinks)).toMatchObject({
      ...bank,
      authorizationUrl: LINK,
    });
  });

  it('a member keeps the link beside the run of its composition, and it ends with that run', () => {
    const memberRun = openParentRun('run-1', undefined, 'test');
    const [scope, run] = [scopeOf({ memberRun }), runOf()];
    noteMissingSignIn(scope, run, { ...bank, authorizationUrl: LINK });
    expect(run.value.signInLinks.size).toBe(0);
    expect(JSON.stringify(scope)).not.toContain('SECRET');
    const verdict = missingSignInVerdict(scope)!;
    expect(verdict).toEqual({ kind: 'sign-in-missing', missing: bank, run: memberRun.link });
    // A verdict crosses a mount as a copy.
    expect(terminalErrorOf(structuredClone(verdict))).toMatchObject({ authorizationUrl: LINK });
    closeParentRun(memberRun);
    expect(signInLinksOf(memberRun.link)).toBeUndefined();
    expect(terminalErrorOf(verdict)).toMatchObject({ ...bank, authorizationUrl: '' });
  });

  it('two members that miss one service each keep their own link', () => {
    const memberRun = openParentRun('run-1', undefined, 'test');
    const [one, two] = [scopeOf({ memberRun }), scopeOf({ memberRun })];
    noteMissingSignIn(one, runOf(), { ...bank, authorizationUrl: `${LINK}_1` });
    noteMissingSignIn(two, runOf(), { ...bank, sessionId: 's9', authorizationUrl: `${LINK}_2` });
    expect(terminalErrorOf(missingSignInVerdict(one)!)).toMatchObject({
      authorizationUrl: `${LINK}_1`,
    });
    expect(terminalErrorOf(missingSignInVerdict(two)!)).toMatchObject({
      authorizationUrl: `${LINK}_2`,
    });
    closeParentRun(memberRun);
  });
});

describe('which sign-ins are missing', () => {
  it('the latest call of a service stands for it, in its first place', () => {
    const [scope, run] = [scopeOf(), runOf(true)];
    noteMissingSignIn(scope, run, { ...bank, authorizationUrl: `${LINK}_1` });
    noteMissingSignIn(scope, run, { ...shop, authorizationUrl: `${LINK}_2` });
    const again = { ...bank, sessionId: 's3', iteration: 3 };
    noteMissingSignIn(scope, run, { ...again, authorizationUrl: `${LINK}_3` });
    expect(scope.missingSignIns).toEqual([again, shop]);
    expect(missingSignInError(again, run.value.signInLinks).authorizationUrl).toBe(`${LINK}_3`);
  });

  it('an issued credential takes only its own service off', () => {
    const scope = scopeOf({ missingSignIns: [bank, shop] });
    signInIsDone(scope, 'bank');
    expect(scope.missingSignIns).toEqual([shop]);
    signInIsDone(scope, 'shop');
    expect(signInIsMissing(scope)).toBe(false);
    expect(missingSignInVerdict(scope)).toBeUndefined();
  });

  it('writes nothing in a turn that never missed one', () => {
    const scope = scopeOf();
    signInIsDone(scope, 'bank');
    expect(scope).toEqual({});
    expect(missingSignInVerdict(scope)).toBeUndefined();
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
