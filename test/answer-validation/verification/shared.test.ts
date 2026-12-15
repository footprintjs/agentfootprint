import { describe, expect, it } from 'vitest';
import { inMemoryArtifacts } from '../../../src/artifacts/inMemoryArtifacts.js';
import { execute, evidence, scope, kind, row } from './host.js';

async function fixture() {
  const store = inMemoryArtifacts();
  const { meta } = await store.put(scope, {
    kind,
    mediaType: 'application/json',
    digest: 'sha-256',
    data: { count: 8 },
  });
  return { store, ref: meta.ref };
}

describe('shared evidence and a single final authorization decision', () => {
  it('keeps the second grant on a shared pending load when the first one expires', async () => {
    const { store, ref } = await fixture();
    const waiting = Promise.withResolvers<void>();
    const joined = Promise.withResolvers<void>();
    let active = true,
      heads = 0,
      gets = 0;
    const delivered = new Map<string, boolean>();
    const output = await execute(
      {
        obligations: [row, { ...row, id: 'other', path: '/other' }],
        allowed: (o) => o.id === 'other' || active,
        async read(o, ctx) {
          if (o.id === 'other') await waiting.promise;
          const read = ctx.artifacts.resolve(ref, { kind });
          if (o.id === 'other') {
            active = false;
            joined.resolve();
          }
          const r = await read;
          delivered.set(o.id, r.ok);
          return r.ok ? { ...evidence, data: r.record.data } : undefined;
        },
      },
      {
        ...store,
        async head(...args) {
          heads++;
          waiting.resolve();
          await joined.promise;
          return store.head(...args);
        },
        async get(...args) {
          gets++;
          return store.get(...args);
        },
      },
      undefined,
      JSON.stringify({ data: { '~a/b': 8 }, other: 8 }),
    );
    expect({ heads, gets }).toEqual({ heads: 1, gets: 1 });
    expect(Object.fromEntries(delivered)).toEqual({ count: false, other: true });
    expect(output.report.checks.map((r) => r.disposition)).toEqual(['unreachable', 'checked-pass']);
    expect(output.report.resolvedRefs).toEqual([ref]);
  });

  it('retires the row and its reference together if permission ends just before the native fold', async () => {
    const { store, ref } = await fixture();
    let current = true;
    const output = await execute(
      {
        allowed: () => current,
        async read(_o, ctx) {
          const result = await ctx.artifacts.resolve(ref, { kind });
          return result.ok ? { ...evidence, data: result.record.data } : undefined;
        },
        admit() {
          // After the route resolves, retire access at the next native boundary.
          queueMicrotask(() => {
            current = false;
          });
          return true;
        },
      },
      store,
    );
    expect(current).toBe(false);
    expect(output.report).toMatchObject({ status: 'unverified', checked: 0, resolvedRefs: [] });
  });
});

describe('new subscribers and final cancellation', () => {
  it('allows a new grant to read after the only pending reader loses authority', async () => {
    const { store, ref } = await fixture();
    const settled = Promise.withResolvers<void>();
    let current = true;
    const result = await execute(
      {
        obligations: [row, { ...row, id: 'later', path: '/other' }],
        allowed: (o) => current || o.id === 'later',
        async read(o, ctx) {
          if (o.id === 'later') await settled.promise;
          const seen = await ctx.artifacts.resolve(ref, { kind });
          if (o.id === row.id) settled.resolve();
          return seen.ok ? { ...evidence, data: seen.record.data } : undefined;
        },
      },
      {
        ...store,
        async head(...args) {
          current = false;
          return store.head(...args);
        },
      },
      undefined,
      JSON.stringify({ data: { '~a/b': 8 }, other: 8 }),
    );
    expect(result.report.checks.map((r) => r.disposition)).toEqual(['unreachable', 'checked-pass']);
    expect(result.report.resolvedRefs).toEqual([ref]);
  });

  it('does not authorize delivery after the caller cancels inside the closing grant decision', async () => {
    const { store, ref } = await fixture();
    const outer = new AbortController();
    let exact = 0;
    const result = await execute(
      {
        base: {
          id: 'host',
          version: '1',
          mode: 'enforce',
          validate: () => ({ checks: [{ id: 'host', disposition: 'checked-pass' }] }),
        },
        allowed: (_o, occurrence) => {
          if (occurrence && ++exact === 5) outer.abort();
          return true;
        },
        async read(_o, ctx) {
          const seen = await ctx.artifacts.resolve(ref, { kind });
          return seen.ok ? { ...evidence, data: seen.record.data } : undefined;
        },
      },
      store,
      outer.signal,
    );
    expect(exact).toBe(5);
    expect(result.report).toMatchObject({
      status: 'unverified',
      reason: 'aborted',
      resolvedRefs: [],
    });
    expect(result.content).toBeUndefined();
  });
});
