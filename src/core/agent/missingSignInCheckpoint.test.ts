import { describe, expect, it } from 'vitest';

import type { MissingSignIn } from './missingSignIn.js';
import {
  admitMissingSignIns,
  missingSignInsOf,
  saveMissingSignIns,
  trackMissingSignIns,
  type TrackedSignIns,
} from './missingSignInCheckpoint.js';

const bank: MissingSignIn = { id: 'one', service: 'bank', tool: 'look_up', iteration: 1 };
const shop: MissingSignIn = { id: 'two', service: 'shop', tool: 'pay', iteration: 2 };
const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...bank, id: String(i) }));

describe('what a crash saves', () => {
  const tracked = (): { missingSignIns?: TrackedSignIns } => ({});

  it('nothing, when no sign-in is or was missing', () => {
    const tracker = tracked();
    expect(missingSignInsOf(tracker)).toBeUndefined();
    saveMissingSignIns(tracker);
    expect(tracker).toEqual({});
    trackMissingSignIns(tracker, []);
    saveMissingSignIns(tracker);
    expect(missingSignInsOf(tracker)).toBeUndefined();
  });

  it('what the completed passes missed, and what the pass that crashed missed', () => {
    const tracker = tracked();
    trackMissingSignIns(tracker, [bank]);
    expect(missingSignInsOf(tracker)).toEqual([bank]);
    saveMissingSignIns(tracker);
    trackMissingSignIns(tracker, [bank, shop]);
    expect(missingSignInsOf(tracker)).toEqual([bank, shop]);
  });

  it('a sign-in is over when the pass that got it is completed, not before', () => {
    const tracker = tracked();
    trackMissingSignIns(tracker, [bank, shop]);
    saveMissingSignIns(tracker);
    trackMissingSignIns(tracker, [shop]);
    expect(missingSignInsOf(tracker)).toEqual([bank, shop]);
    saveMissingSignIns(tracker);
    expect(missingSignInsOf(tracker)).toEqual([shop]);
  });

  it('one row for each service, the latest call in the first place', () => {
    const tracker = tracked();
    trackMissingSignIns(tracker, [bank, shop]);
    saveMissingSignIns(tracker);
    const again = { ...bank, id: 'three', iteration: 3 };
    trackMissingSignIns(tracker, [again, shop]);
    expect(missingSignInsOf(tracker)).toEqual([again, shop]);
  });

  it('copies, with the four fields and no other', () => {
    const tracker = tracked();
    const list = [{ ...bank, authorizationUrl: 'https://SECRET' }];
    trackMissingSignIns(tracker, list);
    list[0]!.service = 'changed';
    expect(missingSignInsOf(tracker)).toEqual([bank]);
  });

  it('never more than it will read back', () => {
    const tracker = tracked();
    const rows = many(2_000).map((row) => ({ ...row, service: row.id }));
    trackMissingSignIns(tracker, rows);
    const saved = missingSignInsOf(tracker)!;
    expect(saved).toHaveLength(1_024);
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
