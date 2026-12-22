import { describe, expect, it, vi } from 'vitest';
import { resolveAnswerValidation } from '../../../src/answer-validation/validate.js';
import {
  routeVerification,
  type Verifier,
} from '../../../src/answer-validation/verification/index.js';
import { lazyVerifier } from '../../../src/answer-validation/verification/lazy.js';
import { verificationPin } from '../../../src/answer-validation/verification/pin.js';
import { evidence, execute, pass, plugin, route, row, setup } from './host.js';

const defer = (load: () => Promise<Verifier>) =>
  lazyVerifier({ key: plugin.key, shows: plugin.shows, reasons: plugin.reasons, load });

describe('lazy verifier enrollment', () => {
  it('pins the same policy without loading code for skipped or refused checks', async () => {
    const load = vi.fn(async () => plugin);
    const lazy = defer(load);
    const pin = (verifier: Verifier) =>
      verificationPin(resolveAnswerValidation(routeVerification(setup({ verifiers: [verifier] }))));
    expect(pin(lazy)).toBe(pin(plugin));
    const verifiers = [lazy];
    const results = await Promise.all([
      execute({ verifiers, routes: [] }),
      execute({ verifiers }, undefined, undefined, '{}'),
      execute({ verifiers, allowed: () => false }),
      execute({ verifiers, read: () => undefined }),
      execute({ verifiers, read: () => ({ ...evidence, revision: 'expired' }) }),
    ]);
    expect(results.map((r) => r.report.checks[0].reason)).toEqual([
      'missing-route',
      'missing-claim',
      'access-denied',
      'missing-evidence',
      'stale-evidence',
    ]);
    expect(load).not.toHaveBeenCalled();
  });

  it('shares only the code, with a frozen declaration and a separate cache per registration', async () => {
    const compare = vi.fn(() => pass);
    const implementation = { ...plugin, compare };
    const load = vi.fn(async () => implementation);
    const source = { key: plugin.key, shows: plugin.shows, reasons: [...plugin.reasons], load };
    const lazy = lazyVerifier(source);
    source.reasons.reverse();
    source.load = vi.fn(async () => {
      throw Error('replaced');
    });
    const first = await execute({ verifiers: [lazy] });
    expect(first.report.status).toBe('passed');
    implementation.compare = vi.fn(() => {
      throw Error('replaced');
    });
    const other = await execute({
      verifiers: [lazy],
      read: () => ({ ...evidence, data: { count: 9 } }),
    });
    expect(other.report.checks[0].reason).toBe('unbound-result');
    expect(compare).toHaveBeenCalledTimes(2);
    expect(load.mock.calls).toEqual([[]]);
    expect((await execute({ verifiers: [defer(load)] })).report.status).toBe('unverified');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it.each([
    { key: 'numbers@2' },
    { shows: 'no-disagreement' as const },
    { whole: true as const },
    { reasons: ['match'] },
    { reasons: ['mismatch', 'match'] },
    { reasons: [...plugin.reasons, 'new'] },
  ])('rejects a changed manifest %j before comparison', async (change) => {
    const compare = vi.fn(() => pass);
    const result = await execute({
      verifiers: [defer(async () => ({ ...plugin, ...change, compare }))],
    });
    expect(result.report.checks[0].reason).toBe('verification-error');
    expect(compare).not.toHaveBeenCalled();
  });

  it('does not read accessors or leak a failed import and can retry', async () => {
    const getter = vi.fn(() => plugin.compare);
    const load = vi
      .fn(async () => plugin)
      .mockRejectedValueOnce(new Error('private detail'))
      .mockResolvedValueOnce(Object.defineProperty({ ...plugin }, 'compare', { get: getter }));
    const verifiers = [defer(load)];
    for (let i = 0; i < 2; i++) {
      const { report } = await execute({ verifiers });
      expect(report.checks[0].reason).toBe('verification-error');
      expect(JSON.stringify(report)).not.toContain('private detail');
    }
    expect(getter).not.toHaveBeenCalled();
    expect((await execute({ verifiers })).report.status).toBe('passed');
  });

  it('refuses a canceled comparison on both cold and warm registrations', async () => {
    const compare = vi.fn(() => pass);
    const load = vi.fn(async () => ({ ...plugin, compare }));
    const lazy = defer(load);
    const canceled = () =>
      lazy.compare({ obligation: row, evidence, value: 8 }, AbortSignal.abort());
    await expect(canceled()).rejects.toMatchObject({ name: 'AbortError' });
    expect(load).not.toHaveBeenCalled();
    expect((await execute({ verifiers: [lazy] })).report.status).toBe('passed');
    await expect(canceled()).rejects.toMatchObject({ name: 'AbortError' });
    expect(compare).toHaveBeenCalledTimes(1);
  });

  it('does not give a newly loaded comparator a witness whose grant was retired', async () => {
    const started = Promise.withResolvers<void>();
    const held = Promise.withResolvers<Verifier>();
    const compare = vi.fn(plugin.compare);
    const load = vi.fn(() => {
      started.resolve();
      return held.promise;
    });
    const verifiers = [defer(load)];
    let active = true;
    const pending = execute({
      verifiers,
      allowed: (_o, occurrence) => occurrence === undefined || active,
    });
    await started.promise;
    active = false;
    held.resolve({ ...plugin, compare });
    expect((await pending).report.checks[0]).toMatchObject({
      disposition: 'unreachable',
      reason: 'access-denied',
    });
    expect(compare).not.toHaveBeenCalled();
    // A new authorized comparison gets a fresh import after the abandoned one.
    expect((await execute({ verifiers })).report.status).toBe('passed');
    expect(load).toHaveBeenCalledTimes(2);
    expect(compare).toHaveBeenCalledTimes(1);
  });

  it('checks elapsed time after loading even before the timeout callback can run', async () => {
    const compare = vi.fn(plugin.compare);
    const clock = vi.spyOn(Date, 'now');
    try {
      const lazy = defer(async () => {
        clock.mockReturnValue(Date.now() + route.timeoutMs + 1);
        return { ...plugin, compare };
      });
      const { report } = await execute({ verifiers: [lazy] });
      expect(report.checks[0].reason).toBe('timeout');
      expect(compare).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });

  it('checks each waiting occurrence independently when two slots share the import', async () => {
    const held = Promise.withResolvers<Verifier>();
    const joined = Promise.withResolvers<void>();
    const load = vi.fn(() => held.promise);
    const lazy = defer(load);
    const compare = vi.fn(plugin.compare);
    let waiting = 0;
    let active = true;
    const enter: Verifier['compare'] = (input, signal) => {
      const pending = lazy.compare(input, signal);
      if (++waiting === 2) joined.resolve();
      return pending;
    };
    const result = execute(
      {
        obligations: [row, { ...row, id: 'other', path: '/other' }],
        verifiers: [{ ...lazy, compare: enter }],
        allowed: (o) => o.id === 'other' || active,
      },
      undefined,
      undefined,
      JSON.stringify({ data: { '~a/b': 8 }, other: 8 }),
    );
    await joined.promise;
    active = false;
    held.resolve({ ...plugin, compare });
    expect((await result).report.checks.map((check) => check.reason)).toEqual([
      'access-denied',
      'match',
    ]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(compare.mock.calls.map(([input]) => input.obligation.id)).toEqual(['other']);
  });

  it('shares a pending import without letting one canceled slot abort another', async () => {
    const held = Promise.withResolvers<Verifier>();
    const load = vi.fn(() => held.promise);
    const compare = vi.fn(() => pass);
    const lazy = defer(load);
    const joined = Promise.withResolvers<void>();
    let calls = 0;
    const entered: Verifier['compare'] = (input, signal) => {
      const pending = lazy.compare(input, signal);
      if (++calls === 2) joined.resolve();
      return pending;
    };
    const verifiers = [{ ...lazy, compare: entered }];
    const controller = new AbortController();
    const first = execute({ verifiers }, undefined, controller.signal);
    const second = execute({ verifiers });
    await Promise.race([joined.promise, first, second]);
    expect(calls).toBe(2);
    expect(load).toHaveBeenCalledTimes(1);
    controller.abort();
    expect((await first).report.reason).toBe('aborted');
    held.resolve({ ...plugin, compare });
    expect((await second).report.status).toBe('passed');
    expect(compare).toHaveBeenCalledTimes(1);
  });

  it('counts loading against the route deadline and discards an abandoned implementation', async () => {
    const late = Promise.withResolvers<Verifier>();
    const abandoned = vi.fn(() => pass);
    const compare = vi.fn(() => pass);
    const load = vi
      .fn(async (): Promise<Verifier> => ({ ...plugin, compare }))
      .mockReturnValueOnce(late.promise);
    const verifiers = [defer(load)];
    const result = await execute({ verifiers, routes: [{ ...route, timeoutMs: 25 }] });
    expect(result.report.checks[0]).toMatchObject({ reason: 'timeout', path: row.path });
    expect((await execute({ verifiers })).report.status).toBe('passed');
    late.resolve({ ...plugin, compare: abandoned });
    expect((await execute({ verifiers })).report.status).toBe('passed');
    expect(abandoned).not.toHaveBeenCalled();
    expect(compare).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
