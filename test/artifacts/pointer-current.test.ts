import { expect, it, vi } from 'vitest';
import {
  Agent,
  checkInApproved,
  defineTool,
  inMemoryArtifacts,
  isPaused,
  type ArtifactStore,
} from '../../src/index.js';
import { bearer } from '../../src/identity.js';
import { mock } from '../../src/providers.js';
import { bindArtifacts } from '../../src/artifacts/capability.js';
import { resolveToolWants } from '../../src/artifacts/wants.js';
import { pausedRequest } from '../helpers/pausedRequest.js';

const scope = { conversationId: 'P' };
const input = {
  kind: 'item',
  mediaType: 'text/plain',
  data: 'original',
  pointer: { version: 1 as const, resourceId: 'one' },
};
const call = (name: string, args: Record<string, string>) => ({
  content: '',
  toolCalls: [{ id: 'c', name, args }],
});
const final = 'finished';
function latch() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

it.each([false, true])(
  'withholds positive redemption after permission withdrawal (resume=%s)',
  async (resume) => {
    const store = inMemoryArtifacts(),
      { meta } = await store.put(scope, input);
    const hold = latch(),
      release = latch();
    let allowed = true,
      entries = 0;
    const make = (first: boolean) =>
      Agent.create({
        model: 'mock',
        provider: mock({ replies: first ? [call('use', { item: meta.ref }), final] : [final] }),
        artifacts: {
          store,
          pointerLiveness: async (req) => {
            hold.resolve();
            await release.promise;
            return { state: 'live', resourceId: req.pointer.resourceId };
          },
        },
        permissionChecker: { name: 'test', check: () => ({ result: allowed ? 'allow' : 'deny' }) },
      })
        .tool(
          defineTool({
            name: 'use',
            description: 'read',
            inputSchema: { type: 'object', properties: { item: { type: 'string' } } },
            wants: { item: 'item' },
            ...(resume && { checkIn: 'always' as const }),
            execute: () => {
              entries++;
              return 'seen';
            },
          }),
        )
        .build();
    let runner = make(true);
    const facts: unknown[] = [];
    runner.on('agentfootprint.artifacts.*', (e) => facts.push(e.payload));
    let pending = runner.run({ message: 'use' }, { sessionId: 'P' });
    if (resume) {
      const paused = await pending;
      if (!isPaused(paused)) throw Error('expected pause');
      runner = make(false);
      runner.on('agentfootprint.artifacts.*', (e) => facts.push(e.payload));
      pending = runner.resume(
        paused.checkpoint,
        checkInApproved({ request: pausedRequest(paused), by: 'owner' }),
      ) as typeof pending;
    }
    await hold.promise;
    allowed = false;
    release.resolve();
    await pending;
    expect(entries).toBe(0);
    expect(JSON.stringify(facts)).not.toContain(meta.ref);
  },
);

it('captures a validated generation before the host can detach the stored descriptor', async () => {
  const store = inMemoryArtifacts(),
    held = latch(),
    release = latch();
  let close!: () => Promise<void>;
  const cap = bindArtifacts(store, scope, {
    registerPointerCleanup: (_k, f) => {
      close = f;
    },
  });
  const meta = await cap.put({ ...input, bindToToolSession: true });
  const result = resolveToolWants(
    store,
    scope,
    'use',
    { item: 'item' },
    { item: meta.ref },
    undefined,
    undefined,
    {
      probe: async (req) => {
        held.resolve();
        await release.promise;
        return { state: 'live', resourceId: req.pointer.resourceId };
      },
    },
  );
  await held.promise;
  const stored = await store.head(scope, meta.ref);
  Reflect.deleteProperty(stored!, 'pointer');
  await close();
  release.resolve();
  expect((await result).ok).toBe(false);
});

it('refuses a first mint after close and allows a new run on the same session label', async () => {
  const store = inMemoryArtifacts(),
    held = latch(),
    release = latch(),
    refs: string[] = [];
  let first = true;
  const agent = Agent.create({
    model: 'mock',
    artifacts: store,
    provider: mock({ replies: [call('mint', {}), final, call('mint', {}), final] }),
  })
    .tool(
      defineTool({
        name: 'mint',
        description: 'create item',
        execute: async (_args, ctx) => {
          if (first) {
            first = false;
            held.resolve();
            await release.promise;
          }
          refs.push((await ctx.artifacts.put({ ...input, bindToToolSession: true })).ref);
          return 'minted';
        },
      }),
    )
    .build();
  const pending = agent.run({ message: 'mint' }, { sessionId: 'P' });
  await held.promise;
  await agent.closeToolSessions({ sessionId: 'P' });
  release.resolve();
  await pending;
  expect(refs).toEqual([]);
  expect((await store.list(scope)).artifacts).toHaveLength(0);
  await agent.run({ message: 'mint' }, { sessionId: 'P' });
  expect(refs).toHaveLength(1);
  await agent.closeToolSessions({ sessionId: 'P' });
  expect((await store.list(scope)).artifacts).toHaveLength(0);
});

it('stops mint publication when close wins after the write attaches', async () => {
  const store = inMemoryArtifacts();
  let close!: () => Promise<void>, closed: Promise<void> | undefined;
  const wrapped: ArtifactStore = {
    ...store,
    async put(s, i) {
      const r = await store.put(s, i);
      return { ...r, swept: [{ ref: 'unused', kind: 'item', bytes: 0, reason: 'ttl' } as const] };
    },
  };
  const events: string[] = [];
  const cap = bindArtifacts(wrapped, scope, {
    registerPointerCleanup: (_key, f) => {
      close = f;
    },
    onEvent: (fact) => {
      events.push(fact.type);
      if (fact.type === 'expired') closed = close();
    },
  });
  await expect(cap.put({ ...input, bindToToolSession: true })).rejects.toThrow(/closed/);
  await closed;
  expect(events).not.toContain('minted');
  expect((await store.list(scope)).artifacts).toHaveLength(0);
});

it('detaches the caller descriptor before a confirmed store write', async () => {
  const inner = inMemoryArtifacts(),
    held = latch(),
    release = latch();
  const wrapped: ArtifactStore = {
    ...inner,
    async put(s, i) {
      const out = await inner.put(s, i);
      held.resolve();
      await release.promise;
      return out;
    },
  };
  let close!: () => Promise<void>;
  const cap = bindArtifacts(wrapped, scope, {
    registerPointerCleanup: (_key, f) => {
      close = f;
    },
  });
  const pointer = { ...input.pointer };
  const minted = cap.put({ ...input, pointer, bindToToolSession: true });
  await held.promise;
  pointer.resourceId = 'edited';
  release.resolve();
  expect((await minted).pointer?.resourceId).toBe('one');
  await close();
  expect((await inner.list(scope)).artifacts).toHaveLength(0);
});

it('classifies all operands before it builds same-kind advice', async () => {
  const store = inMemoryArtifacts(),
    { meta } = await store.put(scope, input);
  const get = store.get.bind(store);
  let targetRead = false;
  const byPhase = {
    ...store,
    async get(s: typeof scope, r: string) {
      const row = await get(s, r);
      if (r === meta.ref) targetRead = true;
      return row;
    },
  };
  const refused = await resolveToolWants(
    byPhase,
    scope,
    'use',
    { first: 'item', second: 'item' },
    { first: 'absent', second: meta.ref },
    undefined,
    undefined,
    {
      probe: () => (targetRead ? { state: 'stale' } : { state: 'live', resourceId: 'one' }),
    },
  );
  if (refused.ok) throw Error('expected refusal');
  expect(refused.refusal).not.toContain(meta.ref);
});

it.each([false, true])(
  'rechecks pointer authority after credentials settle (resume=%s)',
  async (resume) => {
    const store = inMemoryArtifacts(),
      { meta } = await store.put(scope, input);
    const hold = latch(),
      release = latch();
    let permission = true,
      entries = 0;
    const make = (initial: boolean) =>
      Agent.create({
        model: 'mock',
        provider: mock({ replies: initial ? [call('use', { item: meta.ref }), final] : [final] }),
        artifacts: {
          store,
          pointerLiveness: ({ pointer }) => ({ state: 'live', resourceId: pointer.resourceId }),
        },
        permissionChecker: {
          name: 'current',
          check: () => ({ result: permission ? 'allow' : 'deny' }),
        },
        credentials: {
          id: 'external',
          async getCredential() {
            hold.resolve();
            await release.promise;
            return { status: 'issued', credential: bearer('offline') };
          },
        },
      })
        .tool(
          defineTool({
            name: 'use',
            description: 'use',
            needs: { credential: 'external' },
            inputSchema: { type: 'object', properties: { item: { type: 'string' } } },
            wants: { item: 'item' },
            ...(resume && { checkIn: 'always' as const }),
            execute: () => {
              entries++;
              return 'entered';
            },
          }),
        )
        .build();
    let pending = make(true).run({ message: 'use' }, { sessionId: 'P' });
    if (resume) {
      const paused = await pending;
      if (!isPaused(paused)) throw Error('expected pause');
      pending = make(false).resume(
        paused.checkpoint,
        checkInApproved({ request: pausedRequest(paused), by: 'owner' }),
      ) as typeof pending;
    }
    await hold.promise;
    permission = false;
    release.resolve();
    await pending;
    expect(entries).toBe(0);
  },
);

it.each([false, true])(
  'compensates only the confirmed scoped write (crossed=%s)',
  async (crossed) => {
    const store = inMemoryArtifacts();
    const sibling = await store.put(scope, {
      ...input,
      pointer: { ...input.pointer, resourceId: 'other' },
    });
    const removed: string[] = [];
    const wrapped: ArtifactStore = {
      ...store,
      async put(s, i) {
        const result = await store.put(s, i);
        return {
          ...result,
          meta: {
            ...result.meta,
            ref: crossed ? sibling.meta.ref : result.meta.ref,
            pointer: undefined,
          },
        };
      },
      async delete(s, r) {
        removed.push(r);
        await store.delete(s, r);
      },
    };
    const cap = bindArtifacts(wrapped, scope, { registerPointerCleanup: () => {} });
    await expect(cap.put({ ...input, bindToToolSession: true })).rejects.toThrow(/preserve/);
    expect(await store.head(scope, sibling.meta.ref)).not.toBeNull();
    if (crossed) expect(removed).toEqual([]);
    else {
      expect(removed).toHaveLength(1);
      expect((await store.list(scope)).artifacts.map((row) => row.ref)).toEqual([sibling.meta.ref]);
    }
  },
);

it.each([false, true])(
  'preserves an identical older unbound row on an uncertain mint (receipt missing marker=%s)',
  async (missingMarker) => {
    const store = inMemoryArtifacts();
    const previous = await store.put(scope, input);
    let written: string | undefined;
    const remove = vi.fn(store.delete.bind(store));
    const cap = bindArtifacts(
      {
        ...store,
        async put(s, value) {
          const actual = await store.put(s, value);
          written = actual.meta.ref;
          return {
            ...actual,
            meta: {
              ...previous.meta,
              ...(missingMarker && { pointer: undefined }),
            },
          };
        },
        delete: remove,
      },
      scope,
      {
        onEvent(fact) {
          if (fact.type === 'minted') throw new Error('event sink failed');
        },
      },
    );

    await expect(cap.put(input)).rejects.toThrow(missingMarker ? /preserve/ : /event sink failed/);
    expect(remove).not.toHaveBeenCalled();
    expect(written).toBeDefined();
    expect(written).not.toBe(previous.meta.ref);
    expect((await store.list(scope)).artifacts.map((row) => row.ref).sort()).toEqual(
      [previous.meta.ref, written].sort(),
    );
  },
);

it('records truncation as a separate field on the refusal occurrence', async () => {
  const store = inMemoryArtifacts();
  for (let i = 0; i < 12; i++) await store.put(scope, input);
  const agent = Agent.create({
    model: 'mock',
    provider: mock({ replies: [call('use', { item: 'absent' }), final] }),
    artifacts: { store, pointerLiveness: () => ({ state: 'unknown' }) },
  })
    .tool(
      defineTool({
        name: 'use',
        description: 'use',
        inputSchema: { type: 'object', properties: { item: { type: 'string' } } },
        wants: { item: 'item' },
        execute: vi.fn(),
      }),
    )
    .build();
  const facts: unknown[] = [];
  agent.on('agentfootprint.artifacts.refused', (e) => facts.push(e.payload));
  await agent.run({ message: 'use' }, { sessionId: 'P' });
  expect(facts).toContainEqual(
    expect.objectContaining({
      toolCallId: 'c',
      pointerScans: [expect.objectContaining({ kind: 'item', partial: true })],
    }),
  );
});
