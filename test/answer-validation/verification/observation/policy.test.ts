import { describe, expect, it, vi } from 'vitest';
import {
  observationVerification,
  servedFactVerification,
  type ObservationField,
} from '../../../../src/index.js';
import { resolveAnswerValidation } from '../../../../src/answer-validation/validate.js';
import { routeVerification } from '../../../../src/answer-validation/verification/index.js';
import { verificationPin } from '../../../../src/answer-validation/verification/pin.js';
import { asOfMs, primary, revision, run, temperature } from './run.js';

const policy = {
  task: 'station',
  revision,
  allowed: () => true,
  read: () => primary,
};
const field = { ...temperature, freshness: { asOfMs, maxAgeMs: 300_000 } };
const build = (fields: readonly ObservationField[]) =>
  observationVerification({ ...policy, fields });
const pin = (setup: ReturnType<typeof build>) =>
  verificationPin(resolveAnswerValidation(routeVerification(setup)));

describe('bounded and pinned observation declarations', () => {
  it('detaches declarations and changes the pin for a new clock, scope, source or cutoff', () => {
    const declaration = structuredClone(field);
    const setup = build([declaration]);
    const original = pin(setup);
    expect(original).toMatch(/^[0-9a-f]{64}$/u);
    declaration.freshness.maxAgeMs = 400_000;
    expect(pin(setup)).toBe(original);
    for (const changed of [
      declaration,
      { ...field, freshness: { ...field.freshness, asOfMs: asOfMs + 1 } },
      { ...field, scope: 'tomorrow' },
      { ...field, compare: { tool: 'backup', policy: 'primary' as const } },
      { ...field, historicalOccurrence: 'previous' },
      { ...field, snapshot: 'known' },
    ])
      expect(pin(build([changed]))).not.toBe(original);
  });
  it.each(
    [
      [],
      [field, field],
      [{ ...field, subject: 'REDACTED' }],
      [{ ...field, unit: '' }],
      [{ ...field, key: 'age.tempF' }],
      [{ ...field, key: 'agent' }],
      [{ ...field, freshness: { asOfMs, maxAgeMs: -1 } }],
      [{ ...field, freshness: { asOfMs: 0.1, maxAgeMs: 1 } }],
      [{ ...field, compare: { tool: 'primary', policy: 'primary' } }],
      [{ ...field, compare: { tool: 'backup', policy: 'last' } }],
      [{ ...field, compare: { tool: 'backup', policy: 'primary' }, historicalOccurrence: 'old' }],
      Array.from({ length: 17 }, (_, i) => ({ ...field, key: 'field' + i })),
    ].map((fields) => ({ fields })),
  )('rejects invalid declarations %#', ({ fields }) => {
    expect(() => build(fields as ObservationField[])).toThrow();
  });
  it('does not read accessors', () => {
    const getter = vi.fn(() => 'subject');
    expect(() =>
      build([Object.defineProperty({ ...field }, 'subject', { get: getter })]),
    ).toThrow();
    expect(getter).not.toHaveBeenCalled();
  });
  it('declines non-data observed values without a getter call', async () => {
    const getter = vi.fn(() => 72);
    const tempF = Object.defineProperty({ ...primary.values.tempF }, 'value', { get: getter });
    const result = await run({
      fields: [field],
      receipts: [{ ...primary, values: { tempF } }],
      answer: { tempF: 72 },
      typed: () => ({ tempF: 72 }),
    });
    expect(result.delivered).toBe(false);
    expect(getter).not.toHaveBeenCalled();
  });
  it('preserves a zero and false value', async () => {
    const row = primary.values.tempF;
    const fields = [field, { ...field, key: 'raining', unit: 'boolean' }];
    const receipt = {
      ...primary,
      values: { tempF: { ...row, value: 0 }, raining: { ...row, value: false, unit: 'boolean' } },
    };
    const result = await run({ fields, receipts: [receipt], answer: { tempF: 0, raining: false } });
    expect(result.delivered).toBe(true);
    expect(result.report.requestedFacts?.status).toBe('covered');
    expect(result.read).toHaveBeenCalledTimes(1);
  });
  it('rejects a served row shadowing the required identity', () => {
    expect(() =>
      servedFactVerification({
        ...policy,
        field: 'entity',
        tool: 'primary',
        entity: 'S1',
        argument: 'station',
      }),
    ).toThrow();
  });
});
