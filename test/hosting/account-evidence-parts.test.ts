import { afterEach, describe, expect, it } from 'vitest';
import {
  Agent,
  defineTool,
  inMemoryArtifacts,
  recordingPutInput,
  type ArtifactStore,
} from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import { bindArtifacts } from '../../src/artifacts/capability.js';
import { openSavedRecording, recordRun } from '../../src/observe.js';
import { fileRecordingParts } from '../../src/recorders/observability/recordingParts/file.js';
import { harness, type FilingHost } from './turnArtifactsHarness.js';

const { served, closeAll } = harness();
afterEach(closeAll);
const scope = { conversationId: 'evidence' };
const lookup = defineTool({
  name: 'lookup',
  description: 'Read an observation.',
  inputSchema: { type: 'object', properties: {} },
  execute: () => [{ name: 'start', count: 4 }],
});
async function record() {
  const agent = Agent.create({
    provider: mock({
      chunkDelayMs: 0,
      replies: [
        { toolCalls: [{ name: 'lookup', id: 'lookup-1', args: {} }] },
        { content: 'Four observations.' },
      ],
    }),
    model: 'm',
  })
    .tool(lookup)
    .build();
  const rec = recordRun(agent, { accountEvidence: true });
  try {
    await agent.run({ message: 'How many observations?' });
    return rec.toRecording();
  } finally {
    rec.stop();
    await agent.shutdown();
  }
}

async function issue(store: ArtifactStore, recording: unknown, packed = false) {
  const result = await fileRecordingParts(store, scope, recording, { packed });
  if (result.status !== 'filed') throw new Error(result.detail);
  const bytes = (await store.get(scope, result.index.ref))!.data;
  const index = JSON.parse(String(bytes));
  return { ref: result.index.ref, index, parts: result.parts };
}

async function reader(store: ArtifactStore, maxRecordingBytes?: number) {
  const agent = Agent.create({
    provider: mock({ reply: 'unused' }),
    model: 'm',
    artifacts: store,
  }).build();
  const { host } = await served(agent, {
    extra: { answerAccounts: { ...(maxRecordingBytes !== undefined && { maxRecordingBytes }) } },
  });
  return host;
}

function get(host: FilingHost, ref: string, sessionId = scope.conversationId) {
  return host.deliver({ sessionId, artifact: { op: 'account', ref } });
}

describe('hosted incremental evidence', () => {
  it.each([true, false])(
    'checks all tickets and reads only the bound companion, packed=%s',
    async (packed) => {
      const raw = inMemoryArtifacts();
      const recording = await record();
      const { index, ref, parts } = await issue(raw, recording, packed);
      expect(index.format).toBe('agentfootprint.recording.index.v3');
      expect(index.account.ref).toBe(parts.at(-1)!.ref);
      const whole = (await raw.put(scope, recordingPutInput(recording, {}))).meta;
      const reads: string[] = [];
      const store: ArtifactStore = {
        ...raw,
        async get(id, key) {
          reads.push(key);
          return raw.get(id, key);
        },
      };
      const host = await reader(store);
      const oracle = await get(host, whole.ref);
      expect(oracle.artifact).toBeDefined();
      reads.length = 0;
      const response = await get(host, ref);
      expect(response.artifact?.answer).toEqual(oracle.artifact?.answer);
      expect(response.artifact?.answer).toBeDefined();
      expect(reads).toEqual([ref, index.account.ref]);
      reads.length = 0;
      expect((await get(host, ref, 'another')).code).toBe('ERR_ARTIFACT_NOT_FOUND');
      expect(reads).toEqual([]);
      expect((await get(host, ref)).artifact).toEqual(response.artifact);
      expect(reads).toEqual([ref]);
      await raw.delete(scope, parts[0]!.ref);
      expect((await get(host, ref)).code).toBe('ERR_ARTIFACT_NOT_FOUND');
    },
  );

  it('refuses a crossing between two otherwise valid filings of the exact same run', async () => {
    const raw = inMemoryArtifacts();
    const recording = await record();
    const first = await issue(raw, recording);
    const second = await issue(raw, recording);
    const crossed = { ...first.index, account: second.index.account };
    const envelope = await raw.get(scope, first.ref);
    const { kind, mediaType, label } = envelope!.meta;
    const mint = async (data: unknown) =>
      (
        await raw.put(scope, {
          kind,
          mediaType,
          label,
          digest: 'sha-256',
          data: JSON.stringify(data),
        })
      ).meta.ref;
    const host = await reader(raw);
    expect((await get(host, await mint(crossed))).code).toBe('ERR_ARTIFACT_NOT_FOUND');
    expect((await get(host, first.ref)).artifact).toBeDefined();
    for (const account of [
      null,
      { ...first.index.account, extra: true },
      { ...first.index.account, ref: first.index.index.base.ref },
      { ...first.index.account, bytes: -1 },
    ]) {
      const opened = await openSavedRecording(
        bindArtifacts(raw, scope),
        await mint({ ...first.index, account }),
      );
      expect(opened).toMatchObject({ status: 'unavailable', reason: 'invalid-index' });
    }
  });

  it('never substitutes a full read for a missing or invalid companion', async () => {
    const raw = inMemoryArtifacts();
    const { index, ref } = await issue(raw, await record());
    const companion = index.account.ref;
    const tampered: ArtifactStore = {
      ...raw,
      async get(id, key) {
        const row = await raw.get(id, key);
        return row && key === companion ? { ...row, data: 'x'.repeat(row.meta.bytes) } : row;
      },
    };
    expect((await get(await reader(tampered), ref)).code).toBe('ERR_ARTIFACT_NOT_FOUND');
    const host = await reader(raw);
    expect((await get(host, ref)).artifact).toBeDefined();
    await raw.delete(scope, companion);
    expect((await get(host, ref)).code).toBe('ERR_ARTIFACT_NOT_FOUND');
    expect((await get(await reader(raw), ref)).code).toBe('ERR_ARTIFACT_NOT_FOUND');
  });

  it('uses the ordinary format if a detached copy or budget cannot carry the extra facts', async () => {
    const recording = await record();
    const ordinary = await issue(inMemoryArtifacts(), JSON.parse(JSON.stringify(recording)));
    expect(ordinary.index.format).toBe('agentfootprint.recording.index.v2');
    const store = inMemoryArtifacts({ retention: { maxCountPerScope: ordinary.parts.length + 1 } });
    const filed = await issue(store, recording);
    expect(filed.index.format).toBe(ordinary.index.format);
    expect((await get(await reader(store), filed.ref)).artifact).toBeDefined();
    expect((await get(await reader(store, 16), filed.ref)).code).toBe(
      'ERR_RECORDING_TOO_LARGE_FOR_ACCOUNT',
    );
  });

  it('rejects a misleading enrollment on a whole recording', () => {
    expect(() =>
      Agent.create({
        provider: mock({ reply: 'unused' }),
        model: 'm',
        artifacts: {
          store: inMemoryArtifacts(),
          recordings: { layout: 'whole', accountEvidence: true },
        },
      }).build(),
    ).toThrow(/accountEvidence/);
  });

  it.each(['cold', 'cache hit'])(
    'refuses an index swept during a %s account request',
    async (phase) => {
      const raw = inMemoryArtifacts();
      const { ref, index } = await issue(raw, await record());
      let warm = false;
      const store: ArtifactStore = {
        ...raw,
        async head(id, key) {
          const result = await raw.head(id, key);
          if (warm && key === index.account.ref) await raw.delete(id, ref);
          return result;
        },
        async get(id, key) {
          const result = await raw.get(id, key);
          if (phase === 'cold' && key === index.account.ref) await raw.delete(id, ref);
          return result;
        },
      };
      const host = await reader(store);
      if (phase !== 'cold') {
        expect((await get(host, ref)).artifact?.answer).toBeDefined();
        warm = true;
      }
      expect((await get(host, ref)).code).toBe('ERR_ARTIFACT_NOT_FOUND');
      expect(await raw.head(scope, index.account.ref)).toBeTruthy();
    },
  );

  it('compares the root to the original head when the adapter reuses a mutable ticket', async () => {
    const raw = inMemoryArtifacts();
    const { ref } = await issue(raw, await record());
    const ticket = { ...(await raw.head(scope, ref))! };
    const opened = await openSavedRecording(
      {
        async head(id) {
          return id === ref ? ticket : raw.head(scope, id);
        },
        async get(id) {
          const row = await raw.get(scope, id);
          ticket.origin = { runId: 'different-owner' };
          return row && { ...row, meta: ticket };
        },
      },
      ref,
    );
    expect(opened).toEqual({ status: 'unavailable', reason: 'invalid-index' });
  });
});
