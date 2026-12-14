import { afterEach, expect, it } from 'vitest';
import {
  Agent,
  inMemoryArtifacts,
  type ArtifactMeta,
  type ArtifactStore,
  type SweptArtifact,
} from '../../../../src/index.js';
import { mock } from '../../../../src/llm-providers.js';
import { openSavedRecording } from '../../../../src/observe.js';
import { fileRecordingParts } from '../../../../src/recorders/observability/recordingParts/file.js';
import { ALICE, boundOf, harness } from '../../../hosting/turnArtifactsHarness.js';
import { counted, parsedWhole, realRecording, RUN_ID, SCOPE } from './helpers.js';

const { served, closeAll } = harness();
afterEach(closeAll);

it('hands out and reports the original tickets when the store reuses them during onCauseReady', async () => {
  const store = inMemoryArtifacts();
  const issued: ArtifactMeta[] = [];
  const borrowed: ArtifactMeta[] = [];
  const minted: unknown[] = [];
  let ticket: unknown;
  const agent = Agent.create({
    provider: mock({ reply: 'ok' }),
    model: 'mock',
    writeProvenance: 'reads-prefix',
    artifacts: {
      store: {
        ...store,
        async put(scope, input) {
          const result = await store.put(scope, input);
          issued.push(result.meta);
          const meta = structuredClone(result.meta);
          borrowed.push(meta);
          return { ...result, meta };
        },
      },
      recordings: {
        layout: 'parts',
        accountEvidence: true,
        async onCauseReady(input) {
          ticket = input.ticket;
          await Promise.resolve();
          for (const row of borrowed) {
            Object.assign(row, { ref: issued[0].ref, bytes: 1 });
            Object.assign(row.origin!, { runId: 'reused' });
          }
        },
      },
    },
  }).build();
  agent.on('agentfootprint.artifacts.minted', (event) => minted.push(event.payload));
  const { host } = await served(agent, { verify: true });
  const reply = await host.deliver({ input: 'question', sessionId: 's', headers: ALICE });
  expect(reply.output).toBe('ok');
  const index = issued.at(-1)!;
  expect(index.kind).toBe('recording/run-index');
  expect(ticket).toEqual({
    ref: index.ref,
    bytes: index.bytes,
    runId: index.origin!.runId,
    digest: index.digest,
  });
  expect(borrowed.at(-1)!.origin!.runId).toBe('reused');
  expect(boundOf(reply).recording).toEqual({ ref: index.ref, bytes: index.bytes });
  expect(minted).toMatchObject(
    issued.map(({ ref, kind, bytes, origin }) => ({ ref, kind, bytes, origin })),
  );
});

it('writes the actual base and invocation addresses even if put returns the same object every time', async () => {
  const store = inMemoryArtifacts();
  let slot: ArtifactMeta | undefined;
  const adapter: ArtifactStore = {
    ...store,
    async put(scope, input) {
      const result = await store.put(scope, input);
      slot = Object.assign(slot ?? {}, result.meta);
      return { ...result, meta: slot };
    },
  };
  const recording = await realRecording();
  const filed = await fileRecordingParts(adapter, SCOPE, recording, { runId: RUN_ID });
  if (filed.status !== 'filed') throw Error(filed.reason);
  expect(filed.parts.length).toBeGreaterThan(1);
  const opened = await openSavedRecording(counted(store).artifacts, filed.index.ref);
  if (opened.status !== 'ready') throw Error(opened.reason);
  expect(await opened.readWhole()).toEqual({ status: 'ready', recording: parsedWhole(recording) });
});

it('rolls back only this filing when a later failed put reuses an earlier ticket', async () => {
  const store = inMemoryArtifacts();
  const older = await store.put(SCOPE, { kind: 'note', mediaType: 'text/plain', data: 'keep' });
  let slot: ArtifactMeta | undefined;
  const adapter: ArtifactStore = {
    ...store,
    async put(scope, input) {
      if (slot) {
        Object.assign(slot, older.meta);
        throw Error('store busy');
      }
      const result = await store.put(scope, input);
      slot = { ...result.meta };
      return { ...result, meta: slot };
    },
  };
  const filed = await fileRecordingParts(adapter, SCOPE, await realRecording());
  expect(filed).toMatchObject({ status: 'refused', reason: 'store-refused', removed: 1 });
  expect((await store.list(SCOPE)).artifacts).toEqual([older.meta]);
});

it('keeps every eviction when the adapter reuses its sweep row', async () => {
  const store = inMemoryArtifacts({ retention: { maxCountPerScope: 4 } });
  for (let i = 0; i < 4; i++) {
    await store.put(SCOPE, { kind: 'note', mediaType: 'text/plain', data: String(i) });
  }
  const observed: SweptArtifact[] = [];
  let slot: SweptArtifact | undefined;
  const adapter: ArtifactStore = {
    ...store,
    async put(scope, input) {
      const result = await store.put(scope, input);
      observed.push(...result.swept);
      const swept = result.swept.map((row) => (slot = Object.assign(slot ?? {}, row)));
      return { ...result, swept };
    },
  };
  const filed = await fileRecordingParts(adapter, SCOPE, await realRecording());
  expect(filed.status).toBe('filed');
  expect(observed.length).toBeGreaterThan(1);
  expect(filed.swept).toEqual(observed);
});

it('still refuses a mismatched digest when the store exposes it as a non-enumerable property', async () => {
  const store = inMemoryArtifacts();
  const adapter: ArtifactStore = {
    ...store,
    async put(scope, input) {
      const result = await store.put(scope, input);
      const meta = Object.defineProperty({ ...result.meta }, 'digest', {
        enumerable: false,
        value: 'sha-256:' + '0'.repeat(64),
      });
      return { ...result, meta };
    },
  };
  const filed = await fileRecordingParts(adapter, SCOPE, await realRecording());
  expect(filed).toMatchObject({ status: 'refused', reason: 'store-mismatch', removed: 1 });
  expect((await store.list(SCOPE)).artifacts).toEqual([]);
});
