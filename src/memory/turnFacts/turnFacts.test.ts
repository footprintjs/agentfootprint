import { describe, expect, it, vi } from 'vitest';
import { Agent, checkInApproved, defineTool, isCheckInPause } from '../../index.js';
import {
  defineMemory,
  InMemoryStore,
  MEMORY_TYPES,
  readEpisodicTurnFacts,
  type EpisodicTurnFacts,
  type EpisodicTurnFactsSource,
  type MemoryEntry,
} from '../../doors/memory.js';
import { openSavedRecording, recordRun } from '../../observe.js';
import { bindArtifacts, inMemoryArtifacts, recordingPutInput } from '../../artifacts/index.js';
import { mock } from '../../doors/providers.js';
import { captureTurnFacts, withoutTurnFacts } from './index.js';

const identity = { tenant: 'scope', conversationId: 'thread' };
const otherIdentity = { ...identity, conversationId: 'other-thread' };
const noFacts = { status: 'unavailable' };
const visible = 'selection-23-at-capture';

function build(
  store: InMemoryStore,
  turnFacts?: EpisodicTurnFactsSource,
  reactMode: 'classic' | 'dynamic-grouped' = 'classic',
) {
  const prompts: string[] = [];
  const agent = Agent.create({
    model: 'mock',
    reactMode,
    provider: mock({
      respond(request) {
        prompts.push(JSON.stringify(request));
        return { content: 'recorded reply', toolCalls: [], stopReason: 'stop' };
      },
    }),
  })
    .memory(
      defineMemory({
        id: 'chat',
        type: MEMORY_TYPES.EPISODIC,
        strategy: { kind: 'window', size: 10 },
        store,
        ...(turnFacts !== undefined && { turnFacts }),
      }),
    )
    .build();
  return { agent, prompts };
}

function assistant(entries: readonly MemoryEntry[], turn: number): MemoryEntry {
  const entry = entries.find((entry) => entry.id === `msg-${turn}-1`);
  if (entry === undefined) throw new Error('The actual assistant entry was not stored');
  return entry;
}

describe.each(['classic', 'dynamic-grouped'] as const)('episodic facts (%s)', (mode) => {
  it('keeps facts with the actual turn through JSON reopen, isolated from a later provider request', async () => {
    const store = new InMemoryStore();
    const legacy = build(store, undefined, mode);
    await legacy.agent.run({ message: 'legacy question', identity });
    const facts = { selection: visible, capturedAt: '2026-12-03T07:19:58Z', secret: 'private-one' };
    const source = vi.fn(() => facts);
    const armed = build(store, source, mode);
    const recording = recordRun(armed.agent);
    const result = await armed.agent.run(
      { message: 'next question', identity },
      { redact: { fields: { turnFacts: ['secret'] } } },
    );
    expect(result).toBe('recorded reply');
    expect(source).toHaveBeenCalledExactlyOnceWith({ identity, turn: 2 });
    const stored = await store.list(identity);
    expect(stored.entries).toHaveLength(4);
    expect(readEpisodicTurnFacts(assistant(stored.entries, 1))).toEqual(noFacts);
    const own = readEpisodicTurnFacts(assistant(stored.entries, 2));
    expect(own).toEqual({
      status: 'available',
      facts: { selection: visible, capturedAt: facts.capturedAt, secret: '[REDACTED]' },
    });
    expect(JSON.stringify(stored)).not.toContain('private-one');
    expect(armed.prompts[0]).not.toContain(visible);
    const recorded = recording.toRecording();
    const observed = JSON.stringify(recorded);
    expect(observed).toContain(visible);
    expect(observed).not.toContain('private-one');
    const artifacts = inMemoryArtifacts();
    const artifact = await artifacts.put(identity, recordingPutInput(recorded));
    const opened = await openSavedRecording(bindArtifacts(artifacts, identity), artifact.meta.ref);
    if (opened.status !== 'ready') throw new Error(opened.reason);
    const reopenedRecording = await opened.readWhole();
    if (reopenedRecording.status !== 'ready') throw new Error(reopenedRecording.reason);
    expect(reopenedRecording.recording).toEqual(JSON.parse(observed));
    expect(JSON.stringify(reopenedRecording)).toContain(visible);
    expect(JSON.stringify(reopenedRecording)).not.toContain('private-one');

    const reopened = new InMemoryStore();
    const restored: MemoryEntry[] = JSON.parse(JSON.stringify(stored.entries));
    await reopened.putMany(identity, restored);
    expect(readEpisodicTurnFacts(assistant((await reopened.list(identity)).entries, 2))).toEqual(
      own,
    );
    expect((await reopened.list(otherIdentity)).entries).toEqual([]);
    const old = assistant(restored, 1);
    const current = assistant(restored, 2);
    expect(readEpisodicTurnFacts({ ...old, metadata: current.metadata })).toEqual(noFacts);
    expect(
      readEpisodicTurnFacts({ ...current, source: { ...current.source, identity: otherIdentity } }),
    ).toEqual(noFacts);

    const fresh = build(reopened, () => ({ selection: 'current-selection' }), mode);
    const freshRecording = recordRun(fresh.agent);
    await fresh.agent.run({ message: 'use current-selection', identity });
    expect(fresh.prompts[0]).toContain('legacy question');
    expect(fresh.prompts[0]).not.toContain(visible);
    expect(JSON.stringify(freshRecording.toRecording())).not.toContain(visible);
    const now = await reopened.list(identity);
    expect(readEpisodicTurnFacts(assistant(now.entries, 3))).toEqual({
      status: 'available',
      facts: { selection: 'current-selection' },
    });
  });
});

describe('same-key legacy metadata', () => {
  const carrier = 'agentfootprintEpisodicTurnFacts';

  it.each([false, true])(
    'keeps the legacy field in a later native recording (armed=%s)',
    async (armed) => {
      const store = new InMemoryStore();
      const original = build(store);
      await original.agent.run({ message: 'old turn', identity });
      const entry = assistant((await store.list(identity)).entries, 1);
      const metadata = { [carrier]: 'older-host-value', sibling: 'older-sibling-value' };
      await store.putMany(identity, [{ ...entry, metadata }]);
      const later = build(store, armed ? () => ({ selection: visible }) : undefined);
      const recording = recordRun(later.agent);
      await later.agent.run({ message: 'new turn', identity });
      const saved = JSON.stringify(recording.toRecording());
      expect(saved.includes('older-host-value')).toBe(true);
      expect(saved.includes('older-sibling-value')).toBe(true);
      expect(readEpisodicTurnFacts(assistant((await store.list(identity)).entries, 1))).toEqual(
        noFacts,
      );
    },
  );

  it.each([false, true])(
    'withholds a genuine carrier crossed into another conversation (armed=%s)',
    async (armed) => {
      const store = new InMemoryStore();
      await build(store, () => ({ selection: visible })).agent.run({
        message: 'original',
        identity,
      });
      await build(store).agent.run({ message: 'other original', identity: otherIdentity });
      const original = assistant((await store.list(identity)).entries, 1);
      const target = assistant((await store.list(otherIdentity)).entries, 1);
      const crossed: MemoryEntry = JSON.parse(
        JSON.stringify({
          ...target,
          metadata: { ...original.metadata, sibling: 'other-sibling' },
        }),
      );
      const restored = new InMemoryStore();
      const other = (await store.list(otherIdentity)).entries;
      await restored.putMany(
        otherIdentity,
        other.map((entry) => (entry.id === target.id ? crossed : entry)),
      );
      expect(readEpisodicTurnFacts(crossed)).toEqual(noFacts);
      const later = build(
        restored,
        armed ? () => ({ selection: 'current-local-selection' }) : undefined,
      );
      const recording = recordRun(later.agent);
      await later.agent.run({ message: 'follow up', identity: otherIdentity });
      const saved = JSON.stringify(recording.toRecording());
      expect(saved.includes(visible)).toBe(false);
      expect(saved.includes('other-sibling')).toBe(true);
      expect(later.prompts[0]).not.toContain(visible);
    },
  );

  it('preserves unknown legacy descriptors without reading them and omits a bound carrier with unreadable facts', async () => {
    const store = new InMemoryStore();
    const { agent } = build(store, () => ({ selection: visible }));
    await agent.run({ message: 'original', identity });
    const entry = assistant((await store.list(identity)).entries, 1);
    const bound = entry.metadata?.[carrier] as Record<string, unknown>;
    expect(bound).toHaveProperty('binding');
    const get = vi.fn(() => visible);
    const unreadable = Object.defineProperty({ ...bound }, 'observed', {
      get,
      enumerable: true,
    });
    const protectedEntry = { ...entry, metadata: { [carrier]: unreadable, sibling: 'keep' } };
    expect(readEpisodicTurnFacts(protectedEntry)).toEqual(noFacts);
    expect(withoutTurnFacts(protectedEntry).metadata).toEqual({ sibling: 'keep' });
    expect(get).not.toHaveBeenCalled();
    const legacyGetter = vi.fn(() => bound);
    const legacy = {
      ...entry,
      metadata: Object.defineProperty({}, carrier, {
        get: legacyGetter,
        enumerable: true,
      }),
    };
    expect(readEpisodicTurnFacts(legacy)).toEqual(noFacts);
    expect(withoutTurnFacts(legacy)).toBe(legacy);
    expect(legacyGetter).not.toHaveBeenCalled();
    const lookalike = { ...entry, metadata: { [carrier]: { version: 1, binding: bound.binding } } };
    expect(readEpisodicTurnFacts(lookalike)).toEqual(noFacts);
    expect(withoutTurnFacts(lookalike)).toBe(lookalike);

    const future = { ...entry, metadata: { [carrier]: { ...bound, version: 2 } } };
    expect(readEpisodicTurnFacts(future)).toEqual(noFacts);
    expect(withoutTurnFacts(future).metadata).toBeUndefined();
  });
});

describe('episodic facts admission', () => {
  it('keeps a nested fact when only a state-key pattern matches its name', async () => {
    const store = new InMemoryStore();
    const facts = { internalLabel: 'captured-label', selection: visible };
    const { agent } = build(store, () => facts);
    const recording = recordRun(agent);

    await agent.run(
      { message: 'capture selection', identity },
      { redact: { patterns: [/^internalLabel$/] } },
    );

    const entry = assistant((await store.list(identity)).entries, 1);
    expect(readEpisodicTurnFacts(entry)).toEqual({ status: 'available', facts });
    expect(JSON.stringify(recording.toRecording())).toContain(facts.internalLabel);
  });

  it('keeps the ordinary request and message entry shape without a source', async () => {
    const store = new InMemoryStore();
    const { agent, prompts } = build(store);
    await agent.run({ message: 'ordinary', identity });
    const entries = (await store.list(identity)).entries;
    expect(entries.map((entry) => entry.id).sort()).toEqual(['msg-1-0', 'msg-1-1']);
    expect(entries.every((entry) => entry.metadata === undefined)).toBe(true);
    expect(JSON.stringify(entries)).not.toContain('turnFacts');
    expect(prompts).toHaveLength(1);
  });

  it.each([
    ['no contribution', () => undefined, { status: 'none' }],
    ['explicit empty', () => ({}), { status: 'available', facts: {} }],
    ['exact byte bound', () => ({ x: '日'.repeat(1362) + 'aa' }), { status: 'available' }],
    ['one byte over', () => ({ x: '日'.repeat(1362) + 'aaa' }), noFacts],
    [
      'too many fields',
      () => Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`k${i}`, true])),
      noFacts,
    ],
    ['bad number', () => ({ x: Infinity }), noFacts],
    ['nested', () => ({ x: [] } as unknown as EpisodicTurnFacts), noFacts],
    [
      'source failure',
      () => {
        throw new Error('producer-private-error');
      },
      noFacts,
    ],
  ] as const)('handles %s while writing the ordinary reply', async (_, source, expected) => {
    const store = new InMemoryStore();
    const { agent } = build(store, source);
    const recording = recordRun(agent);
    expect(await agent.run({ message: 'ordinary', identity })).toBe('recorded reply');
    const entries = (await store.list(identity)).entries;
    const observed = readEpisodicTurnFacts(assistant(entries, 1));
    expect(observed).toMatchObject(expected);
    expect(entries).toHaveLength(2);
    expect(JSON.stringify(recording.toRecording())).not.toContain('producer-private-error');
  });

  it('collects only after approval and applies the policy added at native resume', async () => {
    const store = new InMemoryStore();
    const source = vi.fn(() => ({ selection: visible, secret: 'private-resumed' }));
    const agent = Agent.create({
      model: 'mock',
      provider: mock({
        replies: [
          { content: '', toolCalls: [{ id: 'confirm-1', name: 'confirm_selection', args: {} }] },
          { content: 'confirmed', toolCalls: [] },
        ],
      }),
    })
      .tool(
        defineTool({
          name: 'confirm_selection',
          description: 'Confirm one inert selection.',
          checkIn: 'always',
          execute: async () => 'confirmed',
        }),
      )
      .memory(
        defineMemory({
          id: 'chat',
          type: MEMORY_TYPES.EPISODIC,
          strategy: { kind: 'window', size: 10 },
          store,
          turnFacts: source,
        }),
      )
      .build();
    const paused = await agent.run({ message: 'confirm', identity });
    if (!isCheckInPause(paused) || paused.checkIn === undefined)
      throw new Error('expected check-in');
    expect(source).not.toHaveBeenCalled();
    expect((await store.list(identity)).entries).toEqual([]);
    await expect(
      agent.resume(
        paused.checkpoint,
        checkInApproved({ request: paused.checkIn, by: 'reviewer' }),
        { redact: { fields: { turnFacts: ['secret'] } } },
      ),
    ).resolves.toBe('confirmed');
    expect(source).toHaveBeenCalledExactlyOnceWith({ identity, turn: 1 });
    const stored = await store.list(identity);
    expect(readEpisodicTurnFacts(assistant(stored.entries, 1))).toEqual({
      status: 'available',
      facts: { selection: visible, secret: '[REDACTED]' },
    });
    expect(JSON.stringify(stored)).not.toContain('private-resumed');
  });

  it('keeps host-ended message persistence when that writer cannot collect facts', async () => {
    const store = new InMemoryStore();
    const respond = vi.fn(() => ({ content: 'unexpected', toolCalls: [] }));
    const source = vi.fn(() => ({ selection: visible }));
    const agent = Agent.create({ model: 'mock', hostEndedTurns: true, provider: mock({ respond }) })
      .memory(
        defineMemory({
          id: 'chat',
          type: MEMORY_TYPES.EPISODIC,
          strategy: { kind: 'window', size: 10 },
          store,
          turnFacts: source,
        }),
      )
      .build();
    const reply = await agent.endTurn(
      { reply: 'host notice', reason: 'host-cap' },
      { message: 'use selection', identity },
    );
    expect(reply).toBe('host notice');
    expect(respond).not.toHaveBeenCalled();
    expect(source).not.toHaveBeenCalled();
    const entries = (await store.list(identity)).entries;
    const hostEntry = assistant(entries, 1);
    expect(hostEntry.value).toMatchObject({ role: 'assistant', content: 'host notice' });
    expect(readEpisodicTurnFacts(hostEntry)).toEqual(noFacts);
  });

  it('refuses a source on read-only memory', () => {
    expect(() =>
      defineMemory({
        id: 'readonly',
        type: MEMORY_TYPES.EPISODIC,
        strategy: { kind: 'window', size: 10 },
        store: new InMemoryStore(),
        readOnly: true,
        turnFacts: () => ({}),
      }),
    ).toThrow('turnFacts requires a synchronous source on writable episodic memory.');
  });

  it('does not execute the source when the native scope cannot prove its policy', () => {
    const source = vi.fn(() => ({ x: 'private' }));
    expect(captureTurnFacts({}, source, identity, 1)).toEqual(noFacts);
    expect(source).not.toHaveBeenCalled();
  });

  it('leaves accessors untouched', async () => {
    const get = vi.fn(() => 'private');
    const source = () => Object.defineProperty({}, 'x', { get, enumerable: true });
    const store = new InMemoryStore();
    const { agent } = build(store, source);
    await agent.run({ message: 'accessor', identity });
    expect(readEpisodicTurnFacts(assistant((await store.list(identity)).entries, 1))).toEqual(
      noFacts,
    );
    expect(get).not.toHaveBeenCalled();
  });
});
