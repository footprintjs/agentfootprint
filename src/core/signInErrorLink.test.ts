import { describe, expect, it } from 'vitest';

import {
  errorForCaller,
  errorInChart,
  givesLinksToCaller,
  withoutLink,
} from './signInErrorLink.js';

const LINK = 'https://bank.example/authorize?state=1';

class NeedsSignIn extends Error {
  readonly code = 'NEEDS';
  constructor(readonly authorizationUrl: string) {
    super('a sign-in is needed');
    this.name = 'NeedsSignIn';
  }
}

describe('what a stage throws', () => {
  it('the same failure without the link, in a run that hands its errors on', () => {
    const scope = {};
    givesLinksToCaller(scope);
    const error = new NeedsSignIn(LINK);
    const shown = errorInChart(scope, error) as NeedsSignIn;
    expect(shown).toBeInstanceOf(NeedsSignIn);
    expect(shown).not.toBe(error);
    expect(shown.authorizationUrl).toBe('');
    expect([shown.name, shown.code, shown.message, shown.stack]).toEqual([
      error.name,
      error.code,
      error.message,
      error.stack,
    ]);
    expect(Object.keys(shown).sort()).toEqual(Object.keys(error).sort());
    expect(error.authorizationUrl).toBe(LINK);
  });

  it('the error itself, in a run of somebody else', () => {
    const error = new NeedsSignIn(LINK);
    expect(errorInChart({}, error)).toBe(error);
    givesLinksToCaller(undefined);
    givesLinksToCaller('text');
  });

  it.each([
    ['an error without a link', new Error('other')],
    ['an error whose link is not known any more', new NeedsSignIn('')],
    ['a link that is no text', Object.assign(new Error('odd'), { authorizationUrl: 5 })],
    ['a value that is no error', 'text'],
    [
      'an error that refuses the read',
      Object.defineProperty(new Error('odd'), 'authorizationUrl', {
        get: () => {
          throw new Error('no');
        },
      }),
    ],
  ])('%s stays as it is', (_name, error) => {
    expect(withoutLink<unknown>(error)).toBe(error);
    expect(errorForCaller(error)).toBe(error);
  });
});

describe('what the caller gets', () => {
  it('the whole error itself', () => {
    const error = new NeedsSignIn(LINK);
    expect(errorForCaller(withoutLink(error))).toBe(error);
  });

  it('the whole error as the cause of the reports about it, and the reports that were shown keep none', () => {
    const error = new NeedsSignIn(LINK);
    const shown = withoutLink(error);
    const report = Object.assign(new TypeError('a branch failed', { cause: shown }), { branch: 1 });
    const outer = new Error('the flow failed', { cause: report });

    const given = errorForCaller(outer) as Error;
    expect(given).not.toBe(outer);
    expect([given.message, given.stack]).toEqual([outer.message, outer.stack]);
    expect(given.cause).toBeInstanceOf(TypeError);
    expect(given.cause).toMatchObject({ message: 'a branch failed', branch: 1 });
    expect((given.cause as Error).cause).toBe(error);
    expect(outer.cause).toBe(report);
    expect(report.cause).toBe(shown);
    expect(Object.keys(given)).toEqual(Object.keys(outer));
  });

  it('a link deeper in the error of a stage, too', () => {
    const error = new NeedsSignIn(LINK);
    const report = new Error('the tools could not be listed', { cause: error });
    const shown = withoutLink(report);
    expect((shown.cause as NeedsSignIn).authorizationUrl).toBe('');
    expect(errorForCaller(shown)).toBe(report);
    expect(report.cause).toBe(error);
  });

  it('each link of an error that names another one with a link as its cause', () => {
    const first = new NeedsSignIn(LINK);
    const error = Object.assign(new NeedsSignIn(LINK), { cause: first });
    const shown = withoutLink(error);
    expect([shown.authorizationUrl, (shown.cause as NeedsSignIn).authorizationUrl]).toEqual([
      '',
      '',
    ]);
    expect(errorForCaller(shown)).toBe(error);
  });

  it('the whole error when it passed two runs, one in the other', () => {
    const error = new NeedsSignIn(LINK);
    const inner = errorForCaller(withoutLink(error));
    expect(errorForCaller(withoutLink(inner))).toBe(error);
  });

  it('a frozen error is no obstacle', () => {
    const error = Object.freeze(new NeedsSignIn(LINK));
    const shown = withoutLink(error);
    expect(shown.authorizationUrl).toBe('');
    expect(errorForCaller(shown)).toBe(error);
  });
});
