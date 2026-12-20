import { describe, expect, it, vi } from 'vitest';
import { absent, absentWest, empty, read } from './policy/fixture.js';
import { fact, pin, plugin, recovery, setup, source, type Strategy } from './strategies.fixture.js';

describe('recovery strategy selection', () => {
  it('prefers an applicable higher priority choice and replays it without another invocation', async () => {
    for (const reversed of [false, true]) {
      const choose = vi.fn(plugin.choose);
      const skip = vi.fn(() => 'stop' as const);
      const registry = [
        { ...plugin, id: 'skip', priority: 1, choose: skip },
        { ...plugin, choose },
        { ...plugin, id: 'unrelated', priority: 100, matches: () => false, choose: skip },
      ];
      const x = setup(reversed ? registry.reverse() : registry);
      const result = await x.run();
      expect(result.delivery).toBe('verified');
      expect(x.calls.map((r) => r.scope)).toEqual(['east', 'north']);
      expect(x.calls[0]).not.toHaveProperty('recoveryStrategy');
      expect(x.calls[1].recoveryStrategy).toEqual({ id: plugin.id, version: plugin.version });
      const expected = {
        defaultRecovery: 'next-scope',
        strategyMode: 'auto',
        strategyOutcome: 'selected',
        strategyId: plugin.id,
        strategyVersion: plugin.version,
        recovery: 'next-scope',
      };
      expect(result.fields[0].recoveryDecision).toEqual(expected);
      expect(await recovery(result.proofs[0])).toMatchObject({ ...expected, retry: true });
      expect(choose).toHaveBeenCalledTimes(1);
      expect(skip).not.toHaveBeenCalled();
      expect(x.calls).toHaveLength(2);
    }
  });
  it('pins a lower priority override to one fact only', async () => {
    const x = setup(
      [
        { ...plugin, priority: 1, choose: () => 'stop' },
        { ...plugin, version: '2' },
      ],
      {
        requests: [fact, { ...fact, id: 'other' }],
        recoveryOverrides: [pin],
      },
    );
    const result = await x.run();
    expect(result.fields.map((f) => f.status)).toEqual(['unknown', 'found']);
    expect(x.calls.map((r) => [r.request.id, r.scope])).toEqual([
      ['fact', 'east'],
      ['other', 'east'],
      ['other', 'north'],
    ]);
    expect(await recovery(result.proofs[0])).toMatchObject({
      strategyMode: 'override',
      strategyId: plugin.id,
      strategyVersion: '1',
      recovery: 'stop',
      retry: false,
    });
    expect(await recovery(result.proofs[1])).toMatchObject({
      strategyMode: 'auto',
      strategyId: plugin.id,
      strategyVersion: '2',
      retry: true,
    });
  });
});

it('preserves the original field shape without registrations or pins', async () => {
  const x = setup([]);
  const report = await x.run();
  expect(x.calls.map((c) => c.scope)).toEqual(['east', 'west']);
  expect(report.fields[0]).not.toHaveProperty('recoveryDecision');
});

it.each([
  ['typed negative', absent, 'absent-in-scope'],
  ['uncertified zero', empty, 'unknown'],
  ['positive evidence', read, 'found'],
] as const)('does not route around %s on a single requested scope', async (_, receipt, status) => {
  const scopes = ['east'];
  const matches = vi.fn(() => true);
  const x = setup([{ ...plugin, matches }], {
    requests: [{ ...fact, scopes }],
    finders: [{ ...source, scopes }],
  });
  x.host.dispatch = async (_, { inputId }) => ({
    inputId,
    resultId: receipt.occurrence,
    receipt: { ...receipt, observedAt: Date.now() },
  });
  const report = await x.run();
  expect(report).toMatchObject({ reads: 1, fields: [{ status }] });
  expect(matches).not.toHaveBeenCalled();
});

it.each([true, false])(
  'requires a typed negative per searched scope (both certified: %s)',
  async (complete) => {
    const scopes = ['east', 'west'];
    const x = setup([{ ...plugin, choose: () => 'default' }], {
      requests: [{ ...fact, scopes }],
      finders: [{ ...source, scopes }],
    });
    x.host.dispatch = async ({ scope }, { inputId }) => {
      const receipt = scope === 'east' ? (complete ? absent : empty) : absentWest;
      return {
        inputId,
        resultId: receipt.occurrence,
        receipt: { ...receipt, observedAt: Date.now() },
      };
    };
    const report = await x.run();
    expect(report).toMatchObject({
      reads: 2,
      delivery: complete ? 'verified' : 'review',
      fields: [
        {
          status: complete ? 'absent-in-scope' : 'unknown',
          recoveryDecision: { strategyMode: 'auto' },
        },
      ],
    });
  },
);

it('binds the plugin and the pinned choice before the first await', async () => {
  const choice = { ...plugin };
  const selected = { ...pin };
  const registry = [choice];
  const x = setup(registry, { recoveryOverrides: [selected] });
  const running = x.run();
  selected.strategy = 'replaced';
  choice.choose = () => 'stop';
  registry.length = 0;
  const report = await running;
  expect(x.calls[1].scope).toBe('north');
  expect(await recovery(report.proofs[0])).toMatchObject({
    strategyMode: 'override',
    strategyId: plugin.id,
  });
});

it('provides immutable inputs without letting one strategy rewrite a later match', async () => {
  const seen: boolean[] = [];
  const skip: Strategy = {
    ...plugin,
    id: 'diagnostic',
    priority: 100,
    matches(context) {
      seen.push(
        [
          context,
          context.request,
          context.request.scopes,
          context.finder,
          context.assessment,
          context.receipt,
          context.receipt.window,
        ].every(Object.isFrozen),
      );
      return false;
    },
  };
  const x = setup([skip, plugin]);
  const result = await x.run();
  expect(seen).toEqual([true]);
  expect(result.fields[0].status).toBe('found');
  expect(x.calls[1].scope).toBe('north');
});

it('keeps the built-in scope on delegation and checks the selected strategy at both gates', async () => {
  const x = setup([{ ...plugin, choose: () => 'default' }]);
  const second: string[] = [];
  const authorize = x.host.authorize;
  x.host.authorize = (read) => {
    if (read.action !== 'initial') second.push(read.recoveryStrategy?.id ?? 'none');
    return authorize(read);
  };
  const report = await x.run();
  expect(x.calls.map((c) => c.scope)).toEqual(['east', 'west']);
  expect(second).toEqual([plugin.id, plugin.id]);
  expect(await recovery(report.proofs[0])).toMatchObject({
    strategyMode: 'auto',
    strategyOutcome: 'selected',
    retry: true,
  });
});

it('records a request for clarification instead of claiming an empty source', async () => {
  const x = setup([{ ...plugin, choose: () => 'ask' }]);
  const report = await x.run();
  expect(report).toMatchObject({ delivery: 'review', reads: 1, fields: [{ status: 'unknown' }] });
  expect(await recovery(report.proofs[0])).toMatchObject({
    strategyMode: 'auto',
    strategyOutcome: 'selected',
    recovery: 'ask',
    retry: false,
  });
});

describe('built-in recovery with no matching plugin', () => {
  it.each([
    ['next-scope', {}],
    ['refresh', { observedAt: 1 }],
    ['resolve-identity', { identity: 'unresolved' }],
    ['retry-same-scope', { outcome: 'failed', transient: true }],
    ['read-missing-portion', { gaps: true, complete: false }],
    ['find-inputs', { matches: 3, usable: 1 }],
  ] as const)('preserves %s', async (action, row) => {
    const scopes = action === 'next-scope' ? fact.scopes : ['east'];
    const intent = action === 'find-inputs' ? 'measurement' : 'existence';
    const choose = vi.fn(plugin.choose);
    const x = setup(
      [{ ...plugin, matches: () => false, choose }],
      {
        requests: [{ ...fact, scopes, intent }],
        finders: [{ ...source, scopes, intent }],
        recovery: [action],
      },
      row,
    );
    const report = await x.run();
    expect(choose).not.toHaveBeenCalled();
    expect(report.delivery).toBe('verified');
    expect(x.calls.map((c) => c.action)).toEqual(['initial', action]);
    expect(x.calls[1]).not.toHaveProperty('recoveryStrategy');
    expect(await recovery(report.proofs[0])).toMatchObject({
      strategyMode: 'builtin',
      strategyOutcome: 'selected',
      defaultRecovery: action,
      recovery: action,
      retry: true,
    });
  });
});
