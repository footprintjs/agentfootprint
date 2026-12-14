import { describe, expect, it, vi } from 'vitest';
import { Agent, inMemoryArtifacts } from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import { indexRecordedCause, recordRun, type RecordedCauseInput } from '../../src/doors/observe.js';
import { REDACTION_MARKER_ID } from '../../src/redaction/marker.js';
import {
  enrollRecordedCause,
  pinRecordedCause,
  verifyRecordedCause,
} from '../../src/recorders/observability/indexedCause/filing.js';
import { capturedRoot } from '../../src/recorders/observability/indexedCause/capture.js';

const scope = { conversationId: 'native' };
const base = {
  provider: mock({ reply: 'OK' }),
  model: 'mock',
  writeProvenance: 'reads-prefix' as const,
};

describe('optional host filing', () => {
  it('requires explicit parts layout and a callable observer', () => {
    const store = inMemoryArtifacts();
    for (const recordings of [
      { onCauseReady: vi.fn() },
      { layout: 'whole', onCauseReady: vi.fn() },
      { layout: 'parts', onCauseReady: true },
    ])
      expect(() =>
        Agent.create({ ...base, artifacts: { store, recordings: recordings as never } }).build(),
      ).toThrow('onCauseReady');
  });

  it.each([
    'policy',
    'no provenance',
    'missing digest',
    'store failure',
    'crossed owner',
    'wrong kind',
  ] as const)('keeps the original answer with no callback on %s', async (reason) => {
    const store = inMemoryArtifacts();
    const put = store.put.bind(store);
    const onCauseReady = vi.fn();
    const agent = Agent.create({
      ...base,
      provider: mock({ reply: 'ok' }),
      ...(reason === 'policy' && { redact: { fields: { history: ['*.content'] } } }),
      ...(reason === 'no provenance' && { writeProvenance: 'off' as const }),
      artifacts: {
        store: {
          ...store,
          async put(who, input) {
            if (reason === 'store failure') throw Error('private store error');
            const result = await put(who, input);
            if (input.kind !== 'recording/run-index') return result;
            const meta = {
              ...result.meta,
              ...(reason === 'missing digest' && { digest: undefined }),
              ...(reason === 'crossed owner' && { origin: { runId: 'wrong' } }),
              ...(reason === 'wrong kind' && { kind: 'recording/run' }),
            };
            return { ...result, meta };
          },
        },
        recordings: { layout: 'parts', onCauseReady },
      },
    }).build();
    expect(await agent.run({ message: 'q', identity: scope })).toBe('ok');
    expect(onCauseReady).not.toHaveBeenCalled();
    expect(
      (await store.list(scope)).artifacts.some((entry) => entry.kind === 'recording/run-index'),
    ).toBe(reason !== 'store failure');
    await agent.shutdown();
  });

  it('awaits the host, expires a retained handle and preserves the answer and index even on hook failure', async () => {
    const store = inMemoryArtifacts();
    let kept: RecordedCauseInput | undefined;
    const agent = Agent.create({
      ...base,
      provider: mock({ reply: 'ok' }),
      artifacts: {
        store,
        recordings: {
          layout: 'parts',
          async onCauseReady(input) {
            await new Promise((resolve) => setTimeout(resolve, 1));
            kept = input;
            throw Error('private host error');
          },
        },
      },
    }).build();
    expect(await agent.run({ message: 'q', identity: scope })).toBe('ok');
    if (!kept) throw Error('missed host hook');
    expect(await store.head(scope, kept.ticket.ref)).toBeTruthy();
    expect(await indexRecordedCause(kept, { db: {} as never })).toEqual({
      status: 'unknown',
      reason: 'invalid-data',
    });
    await agent.shutdown();
  });
});

describe('native names match the split bytes', () => {
  it('refuses changed provenance, unsupported scope and a policy marker in either capture', async () => {
    const agent = Agent.create({ ...base, provider: mock({ reply: 'ok' }) }).build();
    const rec = recordRun(agent);
    await agent.run({ message: 'q', identity: scope });
    rec.stop();
    const original = rec.toRecording();
    const raw = JSON.parse(JSON.stringify(original));
    const owner = raw.events[0].meta.runId;
    expect(capturedRoot(raw, owner, scope).commitLog.length).toBeGreaterThan(0);
    for (const change of [
      (snapshot: typeof raw.snapshot) => {
        snapshot.recorders.push({ id: REDACTION_MARKER_ID });
      },
      (snapshot: typeof raw.snapshot) => {
        snapshot.commitLog[0].redactedPaths.push('secret');
      },
      (snapshot: typeof raw.snapshot) => {
        snapshot.readSources = {};
      },
      (snapshot: typeof raw.snapshot) => {
        snapshot.captureExtent = {};
      },
      (snapshot: typeof raw.snapshot) => {
        snapshot.recorders.push({});
      },
      (snapshot: typeof raw.snapshot) => {
        snapshot.capture = { version: 2 };
      },
      (snapshot: typeof raw.snapshot) => {
        snapshot.initialState.history = [];
      },
      (snapshot: typeof raw.snapshot) => {
        snapshot.sharedState.runIdentity = { conversationId: 'another' };
      },
      (snapshot: typeof raw.snapshot) => {
        snapshot.logAddress.drillPath = ['child'];
      },
      (snapshot: typeof raw.snapshot) => {
        snapshot.commitLog[0].trace[0].readKeys = undefined;
      },
      (snapshot: typeof raw.snapshot) => {
        snapshot.commitLog[0].trace[0].readKeys = Array(129).fill('a');
      },
    ]) {
      const edited = structuredClone(raw);
      change(edited.snapshot);
      expect(() => capturedRoot(edited, owner, scope)).toThrow();
    }
    const ticket = {
      ref: 'art_' + 'a'.repeat(22),
      digest: 'sha-256:' + '0'.repeat(64),
      bytes: 1,
      kind: 'recording/run-index',
      mediaType: 'application/json',
      origin: { runId: owner },
    } as const;
    const callback = vi.fn();
    for (const change of ['prefix', 'ticket', 'owner', 'event', 'engine', 'none']) {
      const copy = structuredClone(raw);
      const notify = enrollRecordedCause(original, owner, scope, callback);
      if (!notify) throw Error('not enrolled');
      if (change === 'prefix') copy.snapshot.commitLog[0].trace[0].readKeys.push('altered');
      if (change === 'owner') copy.events[0].meta.runId = 'another';
      if (change === 'event')
        copy.events.splice(
          copy.events.findIndex((e: { type: string }) => e.type.endsWith('turn_end')),
          1,
        );
      verifyRecordedCause(original, copy, change === 'engine' ? 'other' : copy.snapshot.runId);
      pinRecordedCause(original, ticket, 1, ticket.digest);
      await notify(change === 'ticket' ? { ...ticket, bytes: 2 } : ticket);
      expect(callback).toHaveBeenCalledTimes(change === 'none' ? 1 : 0);
    }
    await agent.shutdown();
  });
});
