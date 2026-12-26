/**
 * suspension — which interrupt answers a pause that is kept (`src/ag-ui/suspension.ts`).
 *
 * The hosts' side, with a reply that was lost: `used-answer-guide.test.ts` and `host.scenario.test.ts`.
 */
import { describe, expect, it } from 'vitest';

import {
  answersPause,
  earlierInterrupts,
  MAX_EARLIER_INTERRUPTS,
  readAgUiSuspension,
} from '../../src/ag-ui/suspension.js';
import type { AgUiSuspension } from '../../src/ag-ui/types.js';

const signIn = { toolCallId: 'c1', authorization: { service: 'bank' } };
const record = (over: Partial<AgUiSuspension> = {}): AgUiSuspension => ({
  version: 1,
  runId: 'run-2',
  interruptId: 'second',
  earlierInterruptIds: ['first'],
  call: { toolCallId: 'call-1', mount: [], client: false },
  rootAgent: true,
  scopes: [],
  ...over,
});

describe('answersPause', () => {
  it('takes the interrupt of the pause, whatever it asks', () => {
    for (const pauseData of [signIn, { checkIn: {} }, { ask: {} }, { awaitingInput: {} }, 'x'])
      expect(answersPause(record(), pauseData, 'second')).toBe(true);
  });

  it('takes an earlier interrupt of the call only while it waits for a sign-in', () => {
    expect(answersPause(record(), signIn, 'first')).toBe(true);
    for (const pauseData of [{ checkIn: {} }, { ask: {} }, { awaitingInput: {} }, 'x', undefined])
      expect(answersPause(record(), pauseData, 'first')).toBe(false);
  });

  it('refuses an interrupt it never handed out', () => {
    expect(answersPause(record(), signIn, 'other')).toBe(false);
    expect(answersPause(record({ earlierInterruptIds: undefined }), signIn, 'first')).toBe(false);
  });
});

describe('earlierInterrupts', () => {
  it('adds the last interrupt of the same call to those before it', () => {
    expect(earlierInterrupts(record(), 'call-1')).toEqual(['first', 'second']);
  });

  it('reads a record that an earlier release kept: it names one interrupt', () => {
    const old = record({ earlierInterruptIds: undefined });
    expect(earlierInterrupts(old, 'call-1')).toEqual(['second']);
  });

  it('starts anew for another call, without a call, and in a run that continues no question', () => {
    expect(earlierInterrupts(record(), 'call-2')).toEqual([]);
    expect(earlierInterrupts(record(), undefined)).toEqual([]);
    expect(earlierInterrupts(record({ call: undefined }), undefined)).toEqual([]);
    expect(earlierInterrupts(record({ interruptId: undefined }), 'call-1')).toEqual([]);
    expect(earlierInterrupts(undefined, 'call-1')).toEqual([]);
  });

  it('keeps the newest, so a record cannot grow with every click', () => {
    let kept = record({ interruptId: 'i0', earlierInterruptIds: undefined });
    for (let click = 1; click <= 40; click += 1)
      kept = record({
        interruptId: `i${click}`,
        earlierInterruptIds: earlierInterrupts(kept, 'call-1'),
      });
    expect(kept.earlierInterruptIds).toHaveLength(MAX_EARLIER_INTERRUPTS);
    expect(kept.earlierInterruptIds!.at(-1)).toBe('i39');
  });
});

describe('readAgUiSuspension', () => {
  it('reads the earlier interrupts back, and refuses a record whose list is not one of texts', () => {
    expect(readAgUiSuspension(structuredClone(record()))).toEqual(record());
    for (const earlierInterruptIds of ['first', [1], { 0: 'first' }, null])
      expect(readAgUiSuspension({ ...record(), earlierInterruptIds })).toBeUndefined();
  });
});
