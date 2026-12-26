import { describe, expect, it, vi } from 'vitest';
import { routeVerification } from '../../../src/answer-validation/verification/index.js';
import { resolveAnswerValidation } from '../../../src/answer-validation/validate.js';
import { verificationPin } from '../../../src/answer-validation/verification/pin.js';
import { answer, evidence, execute, pass, plugin, route, row, setup } from './host.js';

describe('pre-answer obligation selection', () => {
  it('binds a scope and version before any answer, detached from later edits', async () => {
    const mutable = { ...route };
    const check = { ...plugin };
    const config = routeVerification(setup({ routes: [mutable], verifiers: [check] }));
    const selected = resolveAnswerValidation(config);
    mutable.verifier = 'other@2';
    check.compare = () => {
      throw Error('new code');
    };
    const result = await selected.validate(JSON.parse(answer), {
      signal: new AbortController().signal,
      toolCalls: { complete: true, calls: [] },
      artifacts: { resolve: async () => ({ ok: false, reason: 'no-store' }) },
    });
    expect(result.checks).toEqual([{ ...pass, id: 'count:numbers@1', path: row.path }]);
    const pin = verificationPin(selected);
    expect(pin).toMatch(/^[a-f0-9]{64}$/);
    expect(verificationPin(resolveAnswerValidation({ ...config }))).toBe(pin);
    for (const verifier of [
      { ...plugin, shows: 'no-disagreement' as const },
      { ...plugin, whole: true as const },
    ]) {
      const changed = routeVerification(setup({ verifiers: [verifier] }));
      expect(verificationPin(resolveAnswerValidation(changed))).not.toBe(pin);
    }
    expect(() => resolveAnswerValidation({ ...config, mode: 'enforce' })).toThrow();
    expect(() => resolveAnswerValidation({ ...config, requiredPaths: ['/other'] })).toThrow();
    expect(() => routeVerification(setup({ base: config }))).toThrow();
  });
  it('refuses ambiguous, duplicate, unknown and out-of-budget policy entries before dispatch', () => {
    for (const changes of [
      { obligations: [] },
      { obligations: [row, row] },
      { obligations: [row, { ...row, id: 'duplicate' }] },
      { obligations: [{ ...row, id: 'agent' }] },
      { obligations: [{ ...row, path: '/bad~' }] },
      { verifiers: [plugin, plugin] },
      { verifiers: [] },
      { routes: [route, route] },
      { routes: [{ ...route, timeoutMs: 0 }] },
      { routes: [{ ...route, timeoutMs: 5000 }] },
      { routes: [{ ...route, verifier: 'numbers@2' }] },
      { routes: Array(129).fill(route) },
      { verifiers: [{ ...plugin, reasons: ['match', 'match'] }] },
    ])
      expect(() => routeVerification(setup(changes))).toThrow();
  });
  it('keeps both obligations on one path and never substitutes a different contract', async () => {
    const read = vi.fn(() => evidence);
    const result = await execute({
      read,
      obligations: [row, { ...row, id: 'scope', contract: 'v2' }],
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.report.status).toBe('unverified');
    expect(result.report.checks.map((r) => r.reason)).toEqual(['match', 'missing-route']);
    const missing = await execute({ read }, undefined, undefined, '{}');
    expect(read).toHaveBeenCalledTimes(1);
    expect(missing.report.unverifiedRequiredPaths).toEqual([row.path]);
  });
  it('disallows an unbound pass, an invented failure, and diagnostics outside the vocabulary', async () => {
    const wrong = await execute({ read: () => ({ ...evidence, data: { count: 1 } }) });
    expect(wrong.report.checks[0].reason).toBe('unbound-result');
    const forged = await execute({
      verifiers: [
        { ...plugin, compare: () => ({ disposition: 'checked-fail', reason: 'mismatch' }) },
      ],
    });
    expect(forged.report.checks[0].reason).toBe('unbound-result');
    const result = await execute({
      verifiers: [{ ...plugin, compare: () => ({ ...pass, reason: 'untrusted text' }) }],
    });
    expect(JSON.stringify(result.report)).not.toContain('untrusted text');
    expect(result.report.status).toBe('unverified');
  });
  it('retains an existing veto, missing comparison or unreachable row even beside a positive result', async () => {
    // A shape-only pass does not meet the base policy's independent requirement.
    for (const failure of [
      'checked-fail',
      'unreachable',
      'not-applicable',
      'checked-pass',
    ] as const) {
      const result = await execute({
        base: {
          id: 'base',
          version: '1',
          requiredPaths: [row.path],
          validate: () => ({ checks: [{ id: 'prior', path: row.path, disposition: failure }] }),
        },
      });
      expect(result.content).toBeUndefined();
      expect(result.report.status).toBe(failure === 'checked-fail' ? 'failed' : 'unverified');
      expect(result.report.checks.at(-1)?.disposition).toBe('checked-pass');
    }
  });
});

it.each([true, false])(
  'honors the base comparison scope before a routed check, whole=%s',
  async (whole) => {
    const result = await execute({
      base: {
        id: 'base',
        version: '1',
        requiredPaths: [row.path],
        validate: (candidate) => ({
          checks: [
            {
              id: 'object',
              path: '/data',
              disposition:
                JSON.stringify((candidate as { data: unknown }).data) === '{"~a/b":8}'
                  ? 'checked-pass'
                  : 'checked-fail',
              comparedWith: {
                record: 'confirmed-data',
                shows: 'support',
                ...(whole && { whole: true as const }),
              },
            },
          ],
        }),
      },
    });
    expect(result.report.status).toBe(whole ? 'passed' : 'unverified');
  },
);
