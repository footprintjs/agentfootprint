import { describe, expect, it } from 'vitest';

import { causesOf } from './errorCauses.js';

describe('causesOf', () => {
  it('gives the error and what caused it, one after the other', () => {
    const first = new Error('first');
    const second = new TypeError('second', { cause: first });
    const third = new Error('third', { cause: second });
    expect(causesOf(third)).toEqual([third, second, first]);
  });

  it('gives nothing for a value that is no error, and stops at a cause that is none', () => {
    expect(causesOf('text')).toEqual([]);
    expect(causesOf(undefined)).toEqual([]);
    const error = new Error('one', { cause: 'text' });
    expect(causesOf(error)).toEqual([error]);
  });

  it('ends when an error is its own cause', () => {
    const one = new Error('one');
    const two = new Error('two', { cause: one });
    one.cause = two;
    expect(causesOf(one)).toEqual([one, two]);
  });

  it('ends at an error that refuses the read', () => {
    const error = Object.defineProperty(new Error('one'), 'cause', {
      get: () => {
        throw new Error('no');
      },
    });
    expect(causesOf(error)).toEqual([error]);
  });
});
