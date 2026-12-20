import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { pin, plugin, recovery, setup, type Strategy } from './strategies.fixture.js';

describe('registering and pinning policies before execution', () => {
  it.each([
    ['duplicate identity', [plugin, { ...plugin }]],
    ['masked id', [{ ...plugin, id: '[REDACTED]' }]],
    ['empty version', [{ ...plugin, version: '' }]],
    ['invalid priority', [{ ...plugin, priority: 1.5 }]],
    ['missing selector', [{ ...plugin, choose: undefined }]],
    ['sparse registry', Array<Strategy>(2)],
    ['oversized registry', Array.from({ length: 65 }, (_, i) => ({ ...plugin, id: 's' + i }))],
  ] as const)('rejects %s', async (_, registry) => {
    const x = setup(registry as readonly Strategy[]);
    await expect(x.run()).rejects.toThrow();
    expect(x.calls).toHaveLength(0);
  });

  it.each([
    ['unknown fact', [{ ...pin, factId: 'other' }]],
    ['duplicate fact', [pin, pin]],
    ['empty strategy', [{ ...pin, strategy: '' }]],
    ['unspecified version', [{ strategy: pin.strategy, factId: pin.factId }]],
    ['null list', null],
  ] as const)('rejects invalid pins for %s', async (_, pins) => {
    const x = setup([plugin], { recoveryOverrides: pins as never });
    await expect(x.run()).rejects.toThrow();
    expect(x.calls).toHaveLength(0);
  });

  it('does not evaluate accessors when registering a callback', async () => {
    const getter = vi.fn(() => plugin.choose);
    const x = setup([Object.defineProperty({ ...plugin }, 'choose', { get: getter })]);
    await expect(x.run()).rejects.toThrow();
    expect(getter).not.toHaveBeenCalled();
    expect(x.calls).toHaveLength(0);
  });
});

describe('a plugin cannot expand authority', () => {
  it.each(['missing', 'inapplicable'] as const)(
    'requires explicit clarification or review if a pinned strategy is %s',
    async (outcome) => {
      const choose = vi.fn(plugin.choose);
      const x = setup(
        [
          { ...plugin, choose, matches: () => false },
          { ...plugin, choose, id: 'other' },
        ],
        { recoveryOverrides: [{ ...pin, version: outcome === 'missing' ? '2' : '1' }] },
      );
      const report = await x.run();
      expect(report.reads).toBe(1);
      expect(report.fields[0].status).toBe('unknown');
      expect(await recovery(report.proofs[0])).toMatchObject({
        strategyMode: 'override',
        strategyOutcome: outcome,
        retry: false,
        recovery: 'stop',
      });
      expect(choose).not.toHaveBeenCalled();
    },
  );

  it('never breaks a top priority tie by registration order', async () => {
    const choose = vi.fn(plugin.choose);
    const x = setup([
      { ...plugin, choose },
      { ...plugin, id: 'other', choose },
    ]);
    const result = await x.run();
    expect(result.reads).toBe(1);
    expect(choose).not.toHaveBeenCalled();
    expect(await recovery(result.proofs[0])).toMatchObject({
      strategyMode: 'auto',
      strategyOutcome: 'ambiguous',
      recovery: 'stop',
    });
  });

  it.each(['matches', 'choose'] as const)(
    'contains exceptions from %s and hides their details',
    async (phase) => {
      const fail = () => {
        throw new Error('private-failure');
      };
      const x = setup([{ ...plugin, [phase]: fail }]);
      const result = await x.run();
      expect(result.delivery).toBe('review');
      expect(result.reads).toBe(1);
      expect(await recovery(result.proofs[0])).toMatchObject({
        strategyOutcome: 'error',
        retry: false,
      });
      expect(JSON.stringify(result)).not.toContain('private-failure');
    },
  );

  it.each([
    ['outside scope', { action: 'next-scope', scope: 'other' }],
    ['already checked', { action: 'next-scope', scope: 'east' }],
    ['wrong repair', { action: 'refresh', scope: 'east' }],
    ['extra metadata', { action: 'next-scope', scope: 'north', grant: true }],
    ['missing action', { scope: 'north' }],
    ['made up verdict', 'verified'],
    ['non-object reply', null],
  ] as const)('rejects %s', async (_, value) => {
    const x = setup([{ ...plugin, choose: () => value as never }], {
      recovery: ['next-scope', 'refresh'],
    });
    const result = await x.run();
    expect(result.reads).toBe(1);
    expect(result.fields[0]).toMatchObject({ status: 'unknown', observations: [] });
    expect(await recovery(result.proofs[0])).toMatchObject({
      strategyMode: 'auto',
      strategyOutcome: 'invalid',
      retry: false,
      recovery: 'stop',
    });
  });

  it.each(['matches', 'choose'] as const)(
    'observes a rejected Promise from %s without waiting for permission',
    async (phase) => {
      const x = setup([
        { ...plugin, [phase]: () => Promise.reject(new Error('private-rejection')) },
      ]);
      const result = await x.run();
      expect(result.reads).toBe(1);
      expect(await recovery(result.proofs[0])).toMatchObject({
        strategyOutcome: 'error',
        retry: false,
      });
      expect(JSON.stringify(result)).not.toContain('private-rejection');
    },
  );

  it.each(['matches', 'choose'] as const)(
    'observes a foreign rejected Promise from %s and refuses recovery',
    async (phase) => {
      let foreign: Promise<never> | undefined;
      const reject = () => {
        foreign = runInNewContext(
          'Promise.reject(new Error("foreign-rejection"))',
        ) as Promise<never>;
        return foreign;
      };
      const x = setup([{ ...plugin, [phase]: reject }]);
      const result = await x.run();
      // Let Node report any unhandled rejection to Vitest while this test still owns it.
      await setImmediate();
      expect(foreign).toBeDefined();
      expect(foreign).not.toBeInstanceOf(Promise);
      expect(x.calls.map((call) => call.scope)).toEqual(['east']);
      expect(await recovery(result.proofs[0])).toMatchObject({
        strategyOutcome: 'error',
        retry: false,
        recovery: 'stop',
      });
      expect(JSON.stringify(result)).not.toContain('foreign-rejection');
    },
  );

  it.each([
    ['auto', 'revoke'],
    ['auto', 'abort'],
    ['override', 'revoke'],
    ['override', 'abort'],
  ] as const)('stops %s callbacks as soon as a matcher calls %s', async (mode, action) => {
    const controller = new AbortController();
    let allowed = true;
    const matches = vi.fn(() => {
      if (action === 'revoke') allowed = false;
      else controller.abort();
      return true;
    });
    const later = vi.fn(() => false);
    const choose = vi.fn(plugin.choose);
    const x = setup(
      [
        { ...plugin, matches, choose },
        { ...plugin, id: 'later', matches: later, choose },
      ],
      mode === 'override' ? { recoveryOverrides: [pin] } : {},
    );
    x.host.canUse = () => allowed;
    const result = await x.run(controller.signal);
    expect(matches).toHaveBeenCalledTimes(1);
    expect(later).not.toHaveBeenCalled();
    expect(choose).not.toHaveBeenCalled();
    expect(x.calls.map((call) => call.scope)).toEqual(['east']);
    expect(result).toMatchObject({ delivery: 'withheld', fields: [], proofs: [] });
  });

  it('requires an actual boolean from a matcher', async () => {
    const choose = vi.fn(plugin.choose);
    const x = setup([{ ...plugin, choose, matches: () => 1 as never }]);
    expect(await x.run()).toMatchObject({ delivery: 'review', reads: 1 });
    expect(choose).not.toHaveBeenCalled();
  });

  it('does not read a getter in a returned choice', async () => {
    const getter = vi.fn(() => 'north');
    const choice = Object.defineProperty({ action: 'next-scope' }, 'scope', {
      get: getter,
      enumerable: true,
    });
    const x = setup([{ ...plugin, choose: () => choice as never }]);
    expect(await x.run()).toMatchObject({ reads: 1, delivery: 'review' });
    expect(getter).not.toHaveBeenCalled();
  });

  it('limits repeated gaps to one recovery even when budget remains', async () => {
    const choose = vi.fn(plugin.choose);
    const x = setup([{ ...plugin, choose }]);
    const dispatch = x.host.dispatch;
    x.host.dispatch = async (...args) => {
      const out = await dispatch(...args);
      return { ...out, receipt: { ...out.receipt, matches: 0, usable: 0 } };
    };
    expect(await x.run()).toMatchObject({
      delivery: 'review',
      reads: 2,
      fields: [{ status: 'unknown' }],
    });
    expect(choose).toHaveBeenCalledTimes(1);
    expect(x.calls.map((c) => c.scope)).toEqual(['east', 'north']);
  });

  it.each([
    'not enabled',
    'no budget',
    'denied',
    'repeated input',
    'revoked',
    'cancelled',
  ] as const)('blocks a proposed read when %s', async (reason) => {
    let allowed = true;
    const abort = new AbortController();
    const x = setup(
      [
        {
          ...plugin,
          choose(context) {
            if (reason === 'revoked') allowed = false;
            if (reason === 'cancelled') abort.abort();
            return plugin.choose(context);
          },
        },
      ],
      {
        recovery: reason === 'not enabled' ? [] : ['next-scope'],
        budget: { reads: 4, cost: reason === 'no budget' ? 1 : 4, deadlineMs: Date.now() + 60_000 },
      },
    );
    const authorize = x.host.authorize;
    x.host.canUse = () => allowed;
    x.host.authorize = (read) => {
      if (read.action === 'initial') return authorize(read);
      if (reason === 'denied') return;
      if (reason === 'repeated input') return { ...authorize(read)!, inputId: 'east' };
      return authorize(read);
    };
    const result = await x.run(abort.signal);
    expect(result.reads).toBe(1);
    expect(x.calls.map((c) => c.scope)).toEqual(['east']);
    if (reason === 'revoked' || reason === 'cancelled') {
      expect(result).toMatchObject({ delivery: 'withheld', fields: [], proofs: [] });
    } else expect(result.delivery).toBe('review');
  });

  it('keeps review-only strategy failures out of strict replies and proofs', async () => {
    const x = setup([{ ...plugin, choose: () => 'stop' }], { delivery: 'strict' });
    expect(await x.run()).toMatchObject({ delivery: 'withheld', fields: [], proofs: [], reads: 1 });
  });
});
