import { describe, expect, it, vi } from 'vitest';
import {
  assessActionAcknowledgment as assess,
  bindActionClaim,
  type ActionAcknowledgmentInput,
} from '../../../src/answer-validation/correction/index.js';
import { input, prior, model, claim } from './fixture.js';
import { linked, correction } from './acknowledgmentFixture.js';

const saved = linked('I made that up.', input, correction());
const { receipt, binding } = saved;
const check = (data: unknown) => assess(data as ActionAcknowledgmentInput, true);

describe('authenticated host data', () => {
  it.each(['intercepted', 'unknown'] as const)('cannot disown a %s prior', (delivery) => {
    expect(
      bindActionClaim({ ...input, prior: { ...prior, delivery } }, 'k', 'r', false),
    ).toBeUndefined();
    expect(check({ ...saved, history: { ...input, prior: { ...prior, delivery } } })).toEqual({
      state: 'unbound',
    });
  });
  it.each([
    { prior: { ...prior, author: 'parser' } },
    { claim: { ...claim, tool: 'other' } },
    { claim: { ...claim, messageId: 'wrong' } },
    { claim: { ...claim, runId: 'wrong' } },
    { claim: { ...claim, calls: 4 } },
    { claim: { ...claim, timeouts: 1 } },
    { claim: { ...claim, displayName: 'other' } },
    { model },
    { challenged: false },
  ])('fails closed when history changes %#', (change) => {
    expect(check({ ...saved, history: { ...input, ...change } })).toEqual({ state: 'unbound' });
  });
  it.each([
    { claimId: 'different' },
    { runId: 'other' },
    { messageId: 'different' },
    { responseId: 'unrelated' },
    { feedback: true },
    { author: 'app' },
    { response: { ...receipt.response, correction: { ...correction(), claimId: 'wrong' } } },
  ])('does not transfer credit between replies %#', (change) => {
    expect(check({ ...saved, receipt: { ...receipt, ...change } })).toEqual({ state: 'unbound' });
  });
  it.each([
    {},
    { binding: null },
    { binding: { ...binding, calls: 5 } },
    { binding: { ...binding, extra: true } },
    { receipt: null },
    { binding: { ...binding, singleClaim: 'yes' } },
  ])('requires a complete pin %#', (change) => {
    const altered = Object.keys(change).length
      ? { ...saved, ...change }
      : { history: input, receipt };
    expect(check(altered)).toEqual({ state: 'unbound' });
  });
  it.each([
    { answer: '' },
    { answer: '[REDACTED]' },
    { answer: 'x'.repeat(8193) },
    { author: 'model' },
    { correction: null },
    { correction: { ...correction(), action: 'absolve' } },
    { correction: { ...correction(), correctedFacts: { calls: 1 } } },
    { correction: correction('retract', null, 0) },
    { correction: correction('retract', 0, 1) },
    { correction: correction('retract', 1.5, 0) },
    { correction: correction('retract', -1, 0) },
    { correction: correction('retract', Number.MAX_SAFE_INTEGER + 1, 0) },
  ])('cannot fall back to English on malformed input %#', (change) => {
    expect(
      check({ ...saved, receipt: { ...receipt, response: { ...receipt.response, ...change } } }),
    ).toEqual({ state: 'invalid' });
  });
  it('does not downgrade structured-only responses to English', () => {
    const required = bindActionClaim(input, 'subject', 'follow-up', false, {
      requireDeclaration: true,
    });
    expect(
      check({
        ...saved,
        binding: required,
        receipt: { ...receipt, response: { answer: 'I made that up.' } },
      }),
    ).toEqual({ state: 'invalid' });
    expect(check({ ...saved, binding: required }).state).toBe('recorded');
  });
  it('denial and invalid snapshots expose nothing, without invoking getters', () => {
    const getter = vi.fn(() => {
      throw new Error('private');
    });
    const data = Object.defineProperty({ ...saved }, 'history', { get: getter });
    expect(assess(data, false)).toEqual({ state: 'withheld' });
    expect(assess(data, true)).toEqual({ state: 'withheld' });
    expect(getter).not.toHaveBeenCalled();
    expect(bindActionClaim(data as unknown as typeof input, 'a', 'b', false)).toBeUndefined();
    expect(Object.isFrozen(binding)).toBe(true);
  });
});
