import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { bindArtifacts } from '../../src/artifacts/capability.js';
import { resolveToolWants } from '../../src/artifacts/wants.js';
import { artifactRefsInText, isArtifactRef } from '../../src/artifacts/naming.js';
import {
  Agent,
  allow,
  checkInApproved,
  defineTool,
  fileArtifacts,
  inMemoryArtifacts,
  isPaused,
  sqliteArtifacts,
  type ArtifactStore,
  type ArtifactMeta,
  type PointerLiveness,
} from '../../src/index.js';
import { mock } from '../../src/providers.js';
import { bearer } from '../../src/identity.js';
import { recordRun } from '../../src/observe.js';
import { openRecording } from '../../src/debug.js';
import { pausedRequest } from '../helpers/pausedRequest.js';

const scope = { conversationId: 'P' };
const expected = 'sha-256:' + 'a'.repeat(64);
const changed = 'sha-256:' + 'b'.repeat(64);
const pointer = { version: 1 as const, resourceId: 'fixture/1', fingerprint: expected };
const input = { kind: 'file', mediaType: 'application/json', data: { path: 'fixture' }, pointer };
const alive: PointerLiveness = ({ pointer: p }) => ({
  state: 'live',
  resourceId: p.resourceId,
  fingerprint: p.fingerprint,
});
const solve = (store: ArtifactStore, ref: string, probe?: PointerLiveness) =>
  resolveToolWants(store, scope, 'load', { file: 'file' }, { file: ref }, undefined, undefined, {
    probe,
  });

describe('pointer ticket and observation', () => {
  it.each(['file', 'sqlite'] as const)(
    'round-trips %s and keeps the exact grammar',
    async (backend) => {
      const dir = mkdtempSync(join(tmpdir(), 'af-pointer-'));
      try {
        const open = () =>
          backend === 'file'
            ? fileArtifacts({ directory: dir })
            : sqliteArtifacts({ file: join(dir, 'rows.db') });
        const orig = open(),
          meta = (await orig.put(scope, input)).meta;
        if ('close' in orig) (orig.close as () => void)();
        const reader = open();
        try {
          expect(isArtifactRef(meta.ref)).toBe(true);
          expect([...artifactRefsInText('[' + meta.ref + '] ' + meta.ref + 'x')]).toEqual([
            meta.ref,
          ]);
          expect((await reader.head(scope, meta.ref))?.pointer).toMatchObject(pointer);
          expect((await reader.list(scope)).artifacts[0].pointer).toMatchObject(pointer);
          expect((await solve(reader, meta.ref, alive)).ok).toBe(true);
          expect((await solve(reader, meta.ref)).ok).toBe(false);
        } finally {
          if ('close' in reader) (reader.close as () => void)();
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
  it('refuses stripped markers with an affirmative host and preserves an ordinary sibling', async () => {
    const store = inMemoryArtifacts();
    const { meta } = await store.put(scope, input);
    const ordinary = (await store.put(scope, { ...input, pointer: undefined })).meta;
    const strip = (m: ArtifactMeta) => {
      const { pointer: _pointer, ...rest } = m;
      return rest;
    };
    const adapter: ArtifactStore = {
      ...store,
      async get(s, r) {
        const record = await store.get(s, r);
        return record && { ...record, meta: strip(record.meta) };
      },
      async list(s) {
        const page = await store.list(s);
        return { ...page, artifacts: page.artifacts.map(strip) };
      },
    };
    const probe = vi.fn(alive);
    const bad = await solve(adapter, meta.ref, probe);
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.refusal).toContain('may be stale');
      expect(bad.refusal).toContain(ordinary.ref);
      expect(bad.refusal).not.toContain(meta.ref);
    }
    expect(probe).not.toHaveBeenCalled();
    expect((await solve(adapter, ordinary.ref, probe)).ok).toBe(true);
  });
  it('withholds a partially stripped fingerprint before an affirmative host can relax the check', async () => {
    const store = inMemoryArtifacts();
    const { meta } = await store.put(scope, input);
    const strip = (m: ArtifactMeta): ArtifactMeta => {
      if (!m.pointer) throw Error('expected pointer');
      const { fingerprint: _fingerprint, ...marker } = m.pointer;
      return { ...m, pointer: marker };
    };
    const restored: ArtifactStore = {
      ...store,
      async get(s, r) {
        const row = await store.get(s, r);
        return row && { ...row, meta: strip(row.meta) };
      },
      async list(s) {
        const page = await store.list(s);
        return { ...page, artifacts: page.artifacts.map(strip) };
      },
    };
    const probe = vi.fn(alive);
    const result = await solve(restored, meta.ref, probe);
    if (result.ok) throw Error('expected refusal');
    expect(result.refusal).toContain('may be stale');
    expect(result.refusal).not.toContain(meta.ref);
    expect(probe).not.toHaveBeenCalled();
  });
  it.each(['changed', 'gone', 'unknown', 'throws', 'missing', 'invalid', 'replaced'] as const)(
    'withholds %s on both doors',
    async (mode) => {
      const store = inMemoryArtifacts();
      const { meta } = await store.put(scope, input);
      const probe: PointerLiveness = () => {
        if (mode === 'throws') throw Error('secret provider details');
        if (mode === 'gone') return { state: 'stale' };
        if (mode === 'unknown') return { state: 'unknown' };
        return {
          state: 'live',
          resourceId: mode === 'replaced' ? 'different' : pointer.resourceId,
          fingerprint: mode === 'changed' ? changed : mode === 'invalid' ? 'invalid' : undefined,
        };
      };
      const r = await solve(store, meta.ref, probe);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.refusal).not.toContain(meta.ref);
        expect(r.refusal).not.toContain('secret');
        expect(r.refusal).toContain(
          ['changed', 'gone', 'replaced'].includes(mode) ? 'was stale' : 'may be stale',
        );
      }
    },
  );
  it('refuses mint before calling an unsupported adapter and ignores foreign scope or kind', async () => {
    const store = inMemoryArtifacts();
    const byoput = vi.fn(store.put);
    await expect(
      bindArtifacts({ ...store, supportsPointers: undefined, put: byoput }, scope).put(input),
    ).rejects.toThrow('preserve');
    expect(byoput).not.toHaveBeenCalled();
    const a = await store.put({ conversationId: 'other' }, input);
    const b = await store.put(scope, { ...input, kind: 'other' });
    const probe = vi.fn(alive);
    expect((await solve(store, a.meta.ref, probe)).ok).toBe(false);
    expect((await solve(store, b.meta.ref, probe)).ok).toBe(false);
    expect(probe).not.toHaveBeenCalled();
  });
});

const call = (name: string, args: Record<string, unknown>) => ({
  content: '',
  toolCalls: [{ id: 'c', name, args }],
  stopReason: 'tool_use' as const,
});
const final = { content: 'done', toolCalls: [], stopReason: 'stop' as const };
const schema = { type: 'object', properties: { file: { type: 'string' } }, required: ['file'] };
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
describe('public inline and resumed artifact admission', () => {
  it.each([false, true])('fences session close during credentials (resume=%s)', async (resume) => {
    const store = inMemoryArtifacts();
    const failedDelete = vi
      .spyOn(store, 'delete')
      .mockRejectedValue(Error('synthetic deletion failure'));
    let ref = '';
    const owner = Agent.create({
      provider: mock({ replies: [call('mint', {}), final] }),
      model: 'mock',
      artifacts: store,
    })
      .tool(
        defineTool({
          name: 'mint',
          description: 'mint',
          execute: async (_args, ctx) => {
            ref = (await ctx.artifacts.put({ ...input, bindToToolSession: true })).ref;
            return 'minted';
          },
        }),
      )
      .build();
    await owner.run({ message: 'mint' }, { sessionId: 'P' });
    expect(ref).toMatch(/^art_p1_/);
    const other = (await store.put(scope, input)).meta;
    const held = deferred(),
      release = deferred();
    let entries = 0;
    const use = defineTool({
      name: 'load',
      description: 'load',
      inputSchema: schema,
      wants: { file: 'file' },
      ...(resume && { checkIn: 'always' as const }),
      needs: { credential: 'example' },
      execute: async () => {
        entries++;
        return 'entered';
      },
    });
    const make = (calls: boolean) =>
      Agent.create({
        provider: mock({ replies: calls ? [call('load', { file: ref }), final] : [final] }),
        model: 'mock',
        artifacts: { store, pointerLiveness: alive },
        credentials: {
          id: 'example',
          async getCredential() {
            held.resolve();
            await release.promise;
            return { status: 'issued', credential: bearer('fixture') };
          },
        },
      })
        .tool(use)
        .build();
    let result = make(true).run({ message: 'use' }, { sessionId: 'P' });
    if (resume) {
      const paused = await result;
      if (!isPaused(paused)) throw Error('expected pause');
      result = make(false).resume(
        paused.checkpoint,
        checkInApproved({ request: pausedRequest(paused), by: 'tester' }),
      ) as typeof result;
    }
    await held.promise;
    const stored = await store.head(scope, ref);
    Reflect.deleteProperty(stored!, 'pointer');
    await owner.closeToolSessions({ sessionId: 'P' });
    release.resolve();
    await result;
    expect(entries).toBe(0);
    expect(failedDelete).toHaveBeenCalledOnce();
    expect(await owner.closeToolSessions({ sessionId: 'P' })).toBe(0);
    expect((await solve(store, other.ref, alive)).ok).toBe(true);
    expect((await solve(store, ref, alive)).ok).toBe(false);
  });
  it.each([true, false])(
    'rechecks the approved reference before observing an approved call (allow=%s)',
    async (allow) => {
      const store = inMemoryArtifacts();
      const { meta } = await store.put(scope, input);
      const list = vi.spyOn(store, 'list');
      const probe = vi.fn(alive);
      let entries = 0;
      const subjects: unknown[] = [];
      const make = (first: boolean) =>
        Agent.create({
          model: 'mock',
          provider: mock({ replies: first ? [call('load', { file: meta.ref }), final] : [final] }),
          artifacts: { store, pointerLiveness: probe },
          permissionChecker: {
            name: 'test',
            check(req) {
              if (!first && req.capability === 'tool_call') {
                subjects.push(req.context);
                return allow ? { result: 'allow' } : { result: 'deny', rationale: 'retired' };
              }
              return { result: 'allow' };
            },
          },
        })
          .tool(
            defineTool({
              name: 'load',
              description: 'load',
              inputSchema: schema,
              checkIn: 'always',
              wants: { file: 'file' },
              execute: async () => {
                entries++;
                return 'loaded';
              },
            }),
          )
          .build();
      const paused = await make(true).run({ message: 'load' }, { sessionId: 'P' });
      if (!isPaused(paused)) throw Error('expected approval');
      const reader = make(false);
      const evidence: unknown[] = [];
      reader.on('agentfootprint.artifacts.*', (e) => evidence.push(e.payload));
      await reader.resume(
        paused.checkpoint,
        checkInApproved({ request: pausedRequest(paused), by: 'tester' }),
      );
      // Permission is checked again before the observer, after it returns, and at execution after
      // credential waits: each time about the reference that was approved, never about the data.
      expect(subjects).toEqual(Array.from({ length: allow ? 4 : 1 }, () => ({ file: meta.ref })));
      expect(entries).toBe(allow ? 1 : 0);
      expect(probe).toHaveBeenCalledTimes(allow ? 1 : 0);
      expect(list).not.toHaveBeenCalled();
      if (allow)
        expect(evidence).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              pointerChecks: [
                expect.objectContaining({ ref: meta.ref, argName: 'file', purpose: 'redeem' }),
              ],
            }),
          ]),
        );
      else expect(JSON.stringify(evidence)).not.toContain(meta.ref);
    },
  );
});

describe('bounded correction and default behavior', () => {
  it('recommends a live pointer and an ordinary ticket while withholding uncertain, stale and foreign candidates', async () => {
    const store = inMemoryArtifacts();
    const refs = new Map<string, string>();
    for (const state of ['live', 'stale', 'unknown', 'foreign', 'ordinary']) {
      const saved = await store.put(state === 'foreign' ? { conversationId: 'F' } : scope, {
        ...input,
        pointer: state === 'ordinary' ? undefined : { ...pointer, resourceId: state },
      });
      refs.set(state, saved.meta.ref);
    }
    const probe = vi.fn<PointerLiveness>((req) =>
      req.pointer.resourceId === 'live'
        ? alive(req)
        : { state: req.pointer.resourceId === 'stale' ? 'stale' : 'unknown' },
    );
    const result = await solve(store, 'missing', probe);
    if (result.ok) throw Error('expected refusal');
    for (const state of ['live', 'ordinary']) expect(result.refusal).toContain(refs.get(state));
    for (const state of ['stale', 'unknown', 'foreign'])
      expect(result.refusal).not.toContain(refs.get(state));
    expect(result.refusal).toContain('may be stale');
    expect(probe).toHaveBeenCalledTimes(3);
  });

  it('checks the rewritten operand and reopens its occurrence and fingerprint, then refuses a same-path replacement', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'af-operand-'));
    try {
      const path = join(dir, 'sample');
      const fingerprint = () =>
        'sha-256:' + createHash('sha256').update(readFileSync(path)).digest('hex');
      writeFileSync(path, 'original');
      const original = fingerprint();
      const store = inMemoryArtifacts();
      const earlier = (await store.put(scope, input)).meta;
      const current = (
        await store.put(scope, {
          ...input,
          pointer: { ...pointer, resourceId: 'active', fingerprint: original },
        })
      ).meta;
      const probe = vi.fn<PointerLiveness>((req) => ({
        state: 'live',
        resourceId: req.pointer.resourceId,
        fingerprint: fingerprint(),
      }));
      const body = vi.fn(async () => 'loaded');
      const agent = Agent.create({
        provider: mock({ replies: [call('load', { file: earlier.ref }), final] }),
        model: 'mock',
        artifacts: { store, pointerLiveness: probe },
      })
        .tool(
          defineTool({
            name: 'load',
            description: 'load file',
            inputSchema: schema,
            wants: { file: 'file' },
            execute: body,
          }),
        )
        .toolMiddleware({
          name: 'bind-current',
          onToolCall(call) {
            Reflect.set(call.args, 'file', current.ref);
            return allow();
          },
        })
        .build();
      const recorder = recordRun(agent);
      await agent.run({ message: 'load' }, { sessionId: 'P' });
      expect(body).toHaveBeenCalledOnce();
      expect(probe.mock.calls.map(([req]) => req.ref)).toEqual([current.ref]);
      const restored = openRecording(JSON.parse(JSON.stringify(recorder.toRecording())));
      recorder.stop();
      const row = restored.events?.find((e) => e.type === 'agentfootprint.artifacts.resolved');
      expect(row?.payload).toMatchObject({
        toolCallId: 'c',
        callOccurrenceKey: [
          expect.any(Number),
          expect.any(Number),
          expect.any(Number),
          expect.any(Number),
          0,
        ],
        pointerChecks: [
          {
            argName: 'file',
            ref: current.ref,
            purpose: 'redeem',
            result: { state: 'live', expected: original, observed: original },
          },
        ],
      });
      writeFileSync(path, 'replacement');
      const replaced = await solve(store, current.ref, probe);
      if (replaced.ok) throw Error('expected refusal');
      expect(replaced.refusal).toContain('was stale');
      expect(replaced.refusal).not.toContain(current.ref);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('rejects a positive reply when the session closed during the observation', async () => {
    const store = inMemoryArtifacts();
    const started = deferred(),
      release = deferred();
    let close!: () => Promise<void>;
    const cap = bindArtifacts(store, scope, {
      registerPointerCleanup: (_key, callback) => {
        close = callback;
      },
    });
    const meta = await cap.put({ ...input, bindToToolSession: true });
    const pending = solve(store, meta.ref, async (req) => {
      started.resolve();
      await release.promise;
      return alive(req);
    });
    await started.promise;
    await close();
    release.resolve();
    const result = await pending;
    if (result.ok) throw Error('expected refusal');
    expect(result.refusal).toContain('may be stale');
    expect(result.refusal).not.toContain(meta.ref);
    expect(await store.get(scope, meta.ref)).toBeNull();
  });
  it('cancels a timed-out observation and excludes that pointer from the suggested tickets', async () => {
    const store = inMemoryArtifacts();
    const { meta } = await store.put(scope, input);
    let cancelled = false;
    const probe = vi.fn<PointerLiveness>(
      ({ signal }) =>
        new Promise(() => {
          signal.addEventListener('abort', () => {
            cancelled = true;
          });
        }),
    );
    const result = await solve(store, meta.ref, probe);
    if (result.ok) throw Error('expected refusal');
    expect(cancelled).toBe(true);
    expect(result.refusal).toContain('may be stale');
    expect(result.refusal).not.toContain(meta.ref);
    expect(probe).toHaveBeenCalledOnce();
  });

  it('keeps incomplete and unavailable scans distinct from empty', async () => {
    const store = inMemoryArtifacts();
    const noMatch = "The scan found no verified 'file' reference among the candidates it checked.";
    const empty = await solve(store, 'not-present', alive);
    if (empty.ok) throw Error('expected refusal');
    expect(empty.refusal).toContain(noMatch);
    expect(empty.refusal).not.toContain('partial');
    for (let index = 0; index < 14; index++)
      await store.put(scope, {
        ...input,
        pointer: { ...pointer, resourceId: 'candidate/' + index },
      });
    const probe = vi.fn<PointerLiveness>(() => ({ state: 'unknown' }));
    const denied = await solve(store, 'not-present', probe);
    expect(probe).toHaveBeenCalledTimes(10);
    if (denied.ok) throw Error('expected refusal');
    expect(denied.refusal).toContain(noMatch);
    expect(denied.refusal).toContain('partial');
    expect(denied.refusal).toContain('may be stale');
    const failed = await solve(
      {
        ...store,
        async list() {
          throw Error('private detail');
        },
      },
      'not-present',
      probe,
    );
    if (failed.ok) throw Error('expected refusal');
    expect(failed.refusal).toContain(noMatch);
    expect(failed.refusal).toContain('partial');
    expect(failed.refusal).not.toContain('private detail');
  });
  it('withholds the whole suggestion when permission is withdrawn during its host check', async () => {
    const store = inMemoryArtifacts(),
      { meta } = await store.put(scope, input);
    let allowed = true,
      calls = 0;
    const agent = Agent.create({
      model: 'mock',
      provider: mock({ replies: [call('load', { file: 'not-present' }), final] }),
      artifacts: {
        store,
        pointerLiveness: (request) => {
          allowed = false;
          return alive(request);
        },
      },
      permissionChecker: { name: 'current', check: () => ({ result: allowed ? 'allow' : 'deny' }) },
    })
      .tool(
        defineTool({
          name: 'load',
          description: 'load',
          inputSchema: schema,
          wants: { file: 'file' },
          execute: async () => {
            calls++;
            return 'entered';
          },
        }),
      )
      .build();
    const delivered: unknown[] = [];
    agent.on('agentfootprint.stream.tool_end', (e) => delivered.push(e.payload));
    const facts: unknown[] = [];
    agent.on('agentfootprint.artifacts.*', (e) => facts.push(e.payload));
    await agent.run({ message: 'load' }, { sessionId: 'P' });
    expect(calls).toBe(0);
    expect(JSON.stringify([delivered, facts])).not.toContain(meta.ref);
    expect(JSON.stringify(delivered)).toContain('could not be authorized');
  });
  it('leaves ordinary tickets and default refusal wording unchanged', async () => {
    const store = inMemoryArtifacts();
    const plain = { ...input, pointer: undefined };
    const { meta } = await store.put(scope, plain);
    expect(meta.ref).toMatch(/^art_[a-zA-Z0-9]{22}$/);
    expect(meta).not.toHaveProperty('pointer');
    const first = await resolveToolWants(
      store,
      scope,
      'load',
      { file: 'file' },
      { file: meta.ref },
    );
    expect(first).toEqual({
      ok: true,
      args: { file: plain.data },
      wanted: { file: meta },
      resolved: [{ argName: 'file', meta }],
    });
    const absent = await resolveToolWants(
      store,
      scope,
      'load',
      { file: 'file' },
      { file: 'absent' },
    );
    if (absent.ok) throw Error('expected refusal');
    expect(absent.refusal).toContain(
      "These 'file' refs were live in this run's scope when that call was refused: " +
        meta.ref +
        ' (' +
        meta.bytes +
        ' bytes). Pass one of these.',
    );
  });
});
