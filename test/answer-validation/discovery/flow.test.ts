import { describe, it, expect } from 'vitest';
import { findEvidence } from '../../../src/answer-validation/discovery/index.js';
import type {
  FindingPlan,
  FindingHost,
  FindingRead,
} from '../../../src/answer-validation/discovery/types.js';
import type { FindingReceipt } from '../../../src/answer-validation/discovery/policy/index.js';

const spec = {
  task: 'read',
  version: '1',
  metric: 'volume',
  intent: 'existence',
  revision: 'v1',
  unit: 'L',
  predicate: 'any',
  scopes: ['first', 'second'],
} as const;
const request = {
  ...spec,
  id: 'f',
  origin: 'app',
  subject: 'site',
  window: { start: 1, end: 11 },
} as const;
const finder = { ...spec, id: 'reader', priority: 1, tool: 'meter' } as const;
const budget = { reads: 2, cost: 4, deadlineMs: Date.now() + 120000 };
function setup(rows: Partial<FindingReceipt>[], options: Partial<FindingPlan> = {}) {
  const plan: FindingPlan = {
    requests: [request],
    finders: [finder],
    budget,
    recovery: ['next-scope'],
    ...options,
  };
  const calls: FindingRead[] = [];
  const host: FindingHost = {
    authorize: (read) => ({ effects: 'read', revision: 'v1', inputId: read.scope, cost: 2 }),
    canUse: () => true,
    async dispatch(read, grant) {
      calls.push(read);
      const n = calls.length;
      const entry = rows[n - 1];
      if (!entry) throw new Error('Unplanned read');
      const occurrence = 'result-' + n;
      return {
        inputId: grant.inputId,
        resultId: occurrence,
        receipt: {
          occurrence,
          scope: read.scope,
          requestId: read.request.id,
          metric: 'volume',
          unit: 'L',
          predicate: 'any',
          subject: 'site',
          revision: 'v1',
          window: request.window,
          tool: 'meter',
          identity: 'bound',
          outcome: 'returned',
          authorized: true,
          complete: true,
          conflict: false,
          gaps: false,
          examined: 0,
          matches: 0,
          usable: 0,
          ...entry,
        },
      };
    },
  };
  return { host, plan, calls, run: (signal?: AbortSignal) => findEvidence(plan, host, signal) };
}
const found = { examined: 96, matches: 96, usable: 96 };
describe('one bounded finding turn', () => {
  it('can recover from an unverified zero without treating the zero as absence', async () => {
    const { run, calls } = setup([{}, found]);
    const result = await run();
    expect(calls.map((c) => c.scope)).toEqual(['first', 'second']);
    expect(result).toMatchObject({
      delivery: 'verified',
      fields: [{ status: 'found', observations: [{ scope: 'second', matches: 96 }] }],
      reads: 2,
      cost: 4,
    });
    expect(result.proofs).toHaveLength(1);
  });
  it('requires opt-in recovery and a scoped negative', async () => {
    const x = setup([{}, found], { recovery: [] });
    expect(await x.run()).toMatchObject({
      delivery: 'review',
      reads: 1,
      fields: [{ status: 'unknown' }],
    });
    const scoped = setup([{}, found], {
      requests: [{ ...request, scopes: ['first'] }],
      finders: [{ ...finder, scopes: ['first'] }],
    });
    expect(await scoped.run()).toMatchObject({
      delivery: 'review',
      reads: 1,
      fields: [{ status: 'unknown' }],
    });
  });
  it('keeps the fact immutable if the host changes its plan mid-turn', async () => {
    const mutable = { ...request, scopes: ['first', 'second'] };
    const x = setup([{}, found], { requests: [mutable] });
    const promise = x.run();
    mutable.scopes[1] = 'outside';
    expect(await promise).toMatchObject({ reads: 2, delivery: 'verified' });
    expect(x.calls[1].scope).toBe('second');
  });
  it.each(['denied', 'cancel', 'revision', 'write', 'same-input', 'budget', 'cost', 'deadline'])(
    'stops on %s',
    async (reason) => {
      const abort = new AbortController();
      const y = setup([{}, found], {
        budget: { ...budget, reads: reason === 'budget' ? 1 : 2, cost: reason === 'cost' ? 2 : 4 },
      });
      y.host.authorize = (read) => {
        const second = read.scope === 'second';
        if (second && reason === 'cancel') abort.abort();
        if (second && reason === 'denied') return undefined;
        return {
          revision: second && reason === 'revision' ? 'other' : 'v1',
          effects: second && reason === 'write' ? ('write' as never) : 'read',
          inputId: reason === 'same-input' ? 'first' : read.scope,
          cost: 2,
        };
      };
      const result = await findEvidence(
        reason === 'deadline' ? { ...y.plan, budget: { ...budget, deadlineMs: 1 } } : y.plan,
        y.host,
        abort.signal,
      );
      expect(result.delivery).not.toBe('verified');
      expect(y.calls).toHaveLength(reason === 'deadline' ? 0 : 1);
    },
  );
  it('refuses duplicated result identities across different facts', async () => {
    const x = setup([found, found], { requests: [request, { ...request, id: 'f2' }] });
    const dispatch = x.host.dispatch;
    x.host.dispatch = async (...args) => {
      const out = await dispatch(...args);
      return { ...out, resultId: 'same', receipt: { ...out.receipt, occurrence: 'same' } };
    };
    expect(await x.run()).toMatchObject({ reads: 2, delivery: 'withheld', fields: [], proofs: [] });
  });
  it('accounts for each obligation under a single budget and rechecks access', async () => {
    const x = setup([{}, found], { requests: [request, { ...request, id: 'f2' }] });
    expect(await x.run()).toMatchObject({
      reads: 2,
      delivery: 'review',
      fields: [{ status: 'found' }, { status: 'unknown', reason: 'budget' }],
    });
    const y = setup([found, found], { requests: x.plan.requests });
    y.host.canUse = (read) => read.request.id !== 'f' || y.calls.length < 2;
    expect(await y.run()).toMatchObject({ delivery: 'withheld', fields: [], proofs: [] });
  });
  it('does not expose partial results or the trace in strict mode', async () => {
    const x = setup([{}, {}], { delivery: 'strict' });
    expect(await x.run()).toMatchObject({ delivery: 'withheld', fields: [], proofs: [] });
  });
  it.each([true, false])(
    'retries an identical input only on a transient failure (%s)',
    async (transient) => {
      const x = setup([{ outcome: 'failed', transient }, found], {
        recovery: ['retry-same-scope'],
      });
      const result = await x.run();
      expect(x.calls).toHaveLength(transient ? 2 : 1);
      expect(result.fields[0].status).toBe(transient ? 'found' : 'unknown');
    },
  );
  it('does not promise a computation from raw observations', async () => {
    const x = setup([{ ...found, usable: 0 }], {
      requests: [{ ...request, intent: 'measurement' }],
      finders: [{ ...finder, intent: 'measurement' }],
    });
    expect(await x.run()).toMatchObject({
      delivery: 'review',
      fields: [
        {
          status: 'partial',
          reason: 'missing-calculation-inputs',
          observations: [{ matches: 96, usable: 0 }],
        },
      ],
    });
  });
  it('rejects a proposed list, a tie and a duplicate before dispatch', async () => {
    for (const options of [
      { requests: [{ ...request, origin: 'model-proposed' as const }] },
      { finders: [finder, { ...finder, id: 'another' }] },
    ]) {
      const x = setup([], options);
      expect(await x.run()).toMatchObject({ reads: 0, delivery: 'review' });
    }
    const x = setup([], { requests: [request, request] });
    await expect(x.run()).rejects.toThrow();
    expect(x.calls).toHaveLength(0);
  });
});

describe('repair integrity', () => {
  it.each([
    { outcome: 'failed' as const },
    { matches: 0, examined: 0, usable: 0 },
    { matches: 1, examined: 1, usable: 1 },
  ])('retains a partial when recovery is inconclusive or a delta (%j)', async (row) => {
    const x = setup([{ examined: 95, matches: 95, usable: 95, gaps: true, complete: false }, row], {
      requests: [{ ...request, intent: 'measurement' }],
      finders: [{ ...finder, intent: 'measurement' }],
      recovery: ['read-missing-portion'],
    });
    x.host.authorize = (r) => ({ effects: 'read', revision: 'v1', inputId: r.action, cost: 2 });
    expect(await x.run()).toMatchObject({
      delivery: 'review',
      reads: 2,
      fields: [
        {
          status: 'partial',
          reason: row.outcome === 'failed' ? 'read-failed' : 'conflicting-evidence',
          observations: [{ matches: 95 }],
        },
      ],
    });
  });
  it('requires the grant to be identical on dispatch', async () => {
    const x = setup([found]);
    let grants = 0;
    x.host.authorize = () => ({
      effects: 'read',
      revision: 'v1',
      inputId: String(++grants),
      cost: 1,
    });
    expect(await x.run()).toMatchObject({ reads: 0, delivery: 'review' });
  });
  it('discards a late success and signals cancellation to the host', async () => {
    const x = setup([found], { budget: { ...budget, deadlineMs: Date.now() + 60 } });
    const before = x.host.dispatch;
    let seen: AbortSignal | undefined;
    x.host.dispatch = async (r, g, s) => {
      seen = s;
      await new Promise((resolve) => setTimeout(resolve, 100));
      return before(r, g, s);
    };
    expect(await x.run()).toMatchObject({
      reads: 1,
      delivery: 'review',
      fields: [{ reason: 'expired' }],
    });
    expect(seen?.aborted).toBe(true);
  });
});
