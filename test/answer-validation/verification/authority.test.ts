import { describe, expect, it, vi } from 'vitest';
import { inMemoryArtifacts } from '../../../src/artifacts/inMemoryArtifacts.js';
import { evidence, execute, kind, pass, plugin, route, row, scope } from './host.js';

describe('verification lifetime', () => {
  it.each(['head', 'get', 'retained'] as const)(
    'checks the grant at %s and before returning a pending artifact',
    async (phase) => {
      const store = inMemoryArtifacts();
      const { meta } = await store.put(scope, {
        kind,
        mediaType: 'application/json',
        digest: 'sha-256',
        data: { count: 8 },
      });
      let grant = true,
        served = false;
      const get = vi.fn(async (...args: Parameters<typeof store.get>) => {
        const r = await store.get(...args);
        if (phase === 'get') grant = false;
        return r;
      });
      const checked = await execute(
        {
          allowed: () => grant,
          async read(_o, ctx) {
            const result = await ctx.artifacts.resolve(meta.ref, { kind });
            served = result.ok;
            return result.ok ? { ...evidence, data: result.record.data } : undefined;
          },
        },
        {
          ...store,
          get,
          async head(...args) {
            const r = await store.head(...args);
            if (phase === 'head') grant = false;
            return r;
          },
        },
      );
      expect(get).toHaveBeenCalledTimes(phase === 'head' ? 0 : 1);
      expect(served).toBe(phase === 'retained');
      expect(checked.report.resolvedRefs).toEqual(grant ? [meta.ref] : []);
      expect(checked.report.status).toBe(grant ? 'passed' : 'unverified');
    },
  );
  it('does not admit an earlier success after a sibling retires its grant', async () => {
    let active = true;
    const result = await execute({
      obligations: [row, { ...row, id: 'extra', kind: 'extra' }],
      routes: [route, { ...route, kind: 'extra', verifier: 'extra@1' }],
      verifiers: [
        plugin,
        {
          ...plugin,
          key: 'extra@1',
          compare: async () => {
            await new Promise<void>((resolve) => setImmediate(resolve));
            active = false;
            return pass;
          },
        },
      ],
      allowed: (o) => o.id === 'extra' || active,
    });
    expect(result.report.checks.map((c) => c.disposition)).toEqual(['unreachable', 'checked-pass']);
  });
  it('does not enter the verifier if its last authority check cancels', async () => {
    const controller = new AbortController();
    let n = 0;
    const compare = vi.fn(() => pass);
    const result = await execute(
      {
        verifiers: [{ ...plugin, compare }],
        allowed(_o, id) {
          if (id && ++n === 2) controller.abort();
          return true;
        },
      },
      undefined,
      controller.signal,
    );
    expect(n).toBe(2);
    expect(compare).not.toHaveBeenCalled();
    expect(result.report.reason).toBe('aborted');
  });
  it('expires a held check without discarding independent evidence or accepting its late result', async () => {
    const held = Promise.withResolvers<typeof pass>();
    let child: AbortSignal | undefined;
    const result = await execute({
      obligations: [row, { ...row, id: 'extra', kind: 'extra' }],
      routes: [route, { ...route, kind: 'extra', verifier: 'extra@1', timeoutMs: 30 }],
      verifiers: [
        plugin,
        {
          ...plugin,
          key: 'extra@1',
          compare(_i, signal) {
            child = signal;
            return held.promise;
          },
        },
      ],
    });
    expect(child?.aborted).toBe(true);
    held.resolve(pass);
    await Promise.resolve();
    expect(result.report.checks.map((c) => c.reason)).toEqual(['match', 'timeout']);
    expect(result.report.status).toBe('unverified');
  });
});
