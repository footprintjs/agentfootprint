import { describe, expect, it } from 'vitest';

import type { MissingSignIn } from './missingSignIn.js';
import { admitMissingSignIns, missingSignInsFrom } from './missingSignInCheckpoint.js';

const bank: MissingSignIn = { id: 'one', service: 'bank', tool: 'look_up', iteration: 1 };
const shop: MissingSignIn = { id: 'two', service: 'shop', tool: 'pay', iteration: 2 };
const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...bank, id: String(i) }));

describe('what a crash saves', () => {
  it('nothing, when no sign-in is missing', () => {
    for (const state of [
      undefined,
      null,
      {},
      { missingSignIns: [] },
      { missingSignIns: undefined },
    ])
      expect(missingSignInsFrom(state)).toBeUndefined();
  });

  it('every missing sign-in, as a copy, with its four fields and no other', () => {
    const state = { missingSignIns: [{ ...bank, authorizationUrl: 'https://SECRET' }, shop] };
    const saved = missingSignInsFrom(state)!;
    expect(saved).toEqual([bank, shop]);
    state.missingSignIns[1] = bank;
    expect(saved).toEqual([bank, shop]);
  });

  it('never more than it will read back', () => {
    const saved = missingSignInsFrom({ missingSignIns: many(2_000) })!;
    expect(admitMissingSignIns({ missingSignIns: saved })).toEqual(saved);
  });
});

describe('what the retry reads', () => {
  it('the saved list, after JSON, as a copy', () => {
    const checkpoint = JSON.parse(JSON.stringify({ missingSignIns: [bank, shop] }));
    const read = admitMissingSignIns(checkpoint)!;
    expect(read).toEqual([bank, shop]);
    checkpoint.missingSignIns[0].service = 'changed';
    expect(read).toEqual([bank, shop]);
  });

  it('an absent, undefined or empty list says that nothing is missing', () => {
    for (const checkpoint of [{}, { missingSignIns: undefined }, { missingSignIns: [] }])
      expect(admitMissingSignIns(checkpoint)).toBeUndefined();
  });

  const hidden = Object.defineProperty({}, 'missingSignIns', { value: [bank], enumerable: false });
  const computed = { get missingSignIns(): unknown { throw new Error('ran a getter'); } }; // prettier-ignore
  const computedRow = { ...bank, get service(): string { throw new Error('ran a getter'); } }; // prettier-ignore
  const { iteration: _left, ...threeFields } = bank;
  it.each<[string, object]>([
    ['null', { missingSignIns: null }],
    ['a text', { missingSignIns: 'bank' }],
    ['one row without a list', { missingSignIns: bank }],
    ['a row that is null', { missingSignIns: [null] }],
    ['a row that is a list', { missingSignIns: [['one', 'bank', 'look_up', 1]] }],
    ['a row with a field too few', { missingSignIns: [threeFields] }],
    [
      'a row with a field too many',
      { missingSignIns: [{ ...bank, authorizationUrl: 'https://x' }] },
    ],
    ['a service that is no text', { missingSignIns: [{ ...bank, service: 7 }] }],
    ['a tool that is no text', { missingSignIns: [{ ...bank, tool: null }] }],
    ['an id that is no text', { missingSignIns: [{ ...bank, id: 1 }] }],
    ['a pass that is a text', { missingSignIns: [{ ...bank, iteration: '1' }] }],
    ['a pass that is no whole number', { missingSignIns: [{ ...bank, iteration: 1.5 }] }],
    ['a list with a hole', { missingSignIns: [bank, , shop] }], // eslint-disable-line no-sparse-arrays
    ['one damaged row beside a good one', { missingSignIns: [bank, {}] }],
    ['too many rows', { missingSignIns: many(1_025) }],
    ['a list that is inherited', Object.create({ missingSignIns: [bank] })],
    ['a list that is hidden', hidden],
    ['a list behind a getter', computed],
    ['a service behind a getter', { missingSignIns: [computedRow] }],
  ])('refuses %s, and runs none of its code', (_name, checkpoint) => {
    expect(() => admitMissingSignIns(checkpoint)).toThrow(
      new TypeError(
        '[resumeOnError] checkpoint missingSignIns must be a list of { id, service, tool, iteration } when present.',
      ),
    );
  });
});
