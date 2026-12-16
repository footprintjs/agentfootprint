import { afterEach, expect, it } from 'vitest';
import {
  Agent,
  defineTool,
  inMemoryArtifacts,
  requestInput,
  isInputPause,
  type ArtifactStore,
} from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import { openSavedRecording, type Recording } from '../../src/observe.js';
import { bindArtifacts } from '../../src/artifacts/capability.js';
import {
  answerAccounts,
  explainRecording,
  type AnswerAccountsOptions,
} from '../../src/hosting/answerAccounts.js';
import { archivedAccount } from '../../src/recorders/observability/accountEvidence/archive.js';
import { REDACTION_MARKER_ID } from '../../src/redaction/marker.js';
import { harness } from './turnArtifactsHarness.js';

const { served, closeAll } = harness();
afterEach(closeAll);
const scope = { conversationId: 'archive' };
const lookup = defineTool({
  name: 'lookup',
  description: 'Count',
  inputSchema: { type: 'object', properties: {} },
  execute: () => ({ items: [1, 2] }),
});
const year = defineTool({
  name: 'year',
  description: 'Choose',
  inputSchema: { type: 'object', properties: {} },
  execute: () =>
    requestInput({
      id: 'year',
      question: 'Which year?',
      fields: [{ id: 'year', type: 'number', required: true }],
    }),
});
const ask = (name: string) => ({ toolCalls: [{ id: 'same', name, args: {} }] });
async function capture(resume = false) {
  const store = inMemoryArtifacts();
  const agent = Agent.create({
    model: 'mock',
    provider: mock({
      chunkDelayMs: 0,
      replies: [ask('lookup'), ...(resume ? [ask('year')] : []), 'Done.'],
    }),
    artifacts: { store, recordings: { layout: 'parts' } },
  })
    .tools([lookup, year])
    .build();
  try {
    const result = await agent.run({ message: 'Count.', identity: scope });
    if (resume) {
      if (!isInputPause(result)) throw Error('Expected a pause.');
      await agent.resume(result.checkpoint, {
        requestId: result.awaitingInput.requestId,
        values: { year: 2026 },
      });
    }
    const ticket = (await store.list(scope)).artifacts.find(
      (item) => item.kind === 'recording/run-index',
    );
    if (!ticket) throw Error('No ticket');
    const opened = await openSavedRecording(bindArtifacts(store, scope), ticket.ref);
    if (opened.status !== 'ready' || !opened.sizes.base || !opened.runId || !opened.snapshotRunId)
      throw Error('Not archived');
    const saved = await opened.readWhole();
    if (saved.status !== 'ready') throw Error('Missing recording');
    const index = JSON.parse(String((await store.get(scope, ticket.ref))!.data));
    return {
      store,
      ref: ticket.ref,
      runId: opened.runId,
      snapshotId: opened.snapshotRunId,
      limit: opened.sizes.base,
      whole: saved.recording,
      index,
    };
  } finally {
    await agent.shutdown();
  }
}

async function start(store: ArtifactStore, settings: AnswerAccountsOptions) {
  const reader = Agent.create({
    model: 'm',
    provider: mock({ reply: 'unused' }),
    artifacts: store,
  }).build();
  const { host } = await served(reader, { extra: { answerAccounts: settings } });
  return (ref: string, sessionId = scope.conversationId) =>
    host.deliver({ sessionId, artifact: { op: 'account', ref } });
}

it.each([false, true])(
  'serves exactly the saved account at the root byte boundary, resumed=%s',
  async (resume) => {
    const { store, whole, runId, ref, index, limit } = await capture(resume);
    const reads: string[] = [];
    const metered: ArtifactStore = {
      ...store,
      async get(id, key) {
        reads.push(key);
        return store.get(id, key);
      },
    };
    for (const config of [
      { maxRecordingBytes: limit },
      { maxRecordingBytes: limit - 1, archivedParts: true },
    ]) {
      const denied = await start(metered, config);
      expect((await denied(ref)).code).toBe('ERR_RECORDING_TOO_LARGE_FOR_ACCOUNT');
      expect(reads.splice(0)).toEqual([ref]);
    }
    for (const declarations of [{}, { tools: { lookup: { rowsAt: 'items' } } }]) {
      const read = await start(metered, {
        archivedParts: true,
        maxRecordingBytes: limit,
        declarations,
      });
      const actual = await read(ref);
      const oracle = explainRecording({ data: whole, runId }, declarations);
      expect(actual.artifact?.answer).toBeDefined();
      expect(actual.artifact?.answer).toStrictEqual(oracle);
      expect(oracle?.account.run.value?.resumedLeg).toBe(resume);
      if (resume) expect(oracle?.account.facts.beforePause?.[0]?.toolName).toBe('lookup');
      expect(reads.splice(0)).toEqual([ref, index.base.ref]);
      expect((await read(ref, 'someone-else')).code).toBe('ERR_ARTIFACT_NOT_FOUND');
      expect(reads).toEqual([]);
      expect((await read(ref)).artifact?.answer).toEqual(oracle);
      expect(reads.splice(0)).toEqual([ref]);
    }
    const read = await start(metered, { archivedParts: true, maxRecordingBytes: limit });
    expect((await read(ref)).artifact?.answer).toBeDefined();
    await store.delete(scope, index.parts[0].ref);
    expect((await read(ref)).code).toBe('ERR_ARTIFACT_NOT_FOUND');
  },
);

it.each(['root', 'part', 'digest'])(
  'retires the projection if %s is lost during the base read',
  async (removed) => {
    const { store, ref, index, limit } = await capture();
    let hide = false;
    const changed: ArtifactStore = {
      ...store,
      async get(id, key) {
        const row = await store.get(id, key);
        if (key === index.base.ref) hide = true;
        return row;
      },
      async head(id, key) {
        const row = await store.head(id, key);
        if (!row || !hide) return row;
        if (
          (removed === 'root' && key === ref) ||
          (removed === 'part' && key === index.parts[0].ref)
        )
          return null;
        if (removed === 'digest' && key === ref)
          return { ...row, digest: 'sha-256:' + 'f'.repeat(64) };
        return row;
      },
    };
    const read = await start(changed, { archivedParts: true, maxRecordingBytes: limit });
    expect((await read(ref)).code).toBe('ERR_ARTIFACT_NOT_FOUND');
    hide = false;
    expect((await read(ref)).code).toBe('ERR_ARTIFACT_NOT_FOUND');
  },
);

it('requires a complete current archive and exact occurrence even when provider IDs repeat', async () => {
  const { whole, runId, snapshotId, limit } = await capture(true);
  const read = (r: Recording, owner = runId) => archivedAccount(r, snapshotId, owner, limit);
  expect(read(whole)).toBeDefined();
  expect(read(whole, 'other')).toBeUndefined();
  const changed = () => JSON.parse(JSON.stringify(whole));
  const wrong = changed();
  const end = wrong.events.find(
    (e: { type: string }) => e.type === 'agentfootprint.stream.tool_end',
  );
  end.payload.callOccurrenceKey = wrong.snapshot.initialState.history[2].callOccurrenceKey;
  expect(read(wrong)).toBeUndefined();
  const crossed = changed();
  crossed.snapshot.initialState.history[0].content = 'different question';
  expect(read(crossed)).toBeUndefined();
  const masked = changed();
  masked.snapshot.recorders.push({ id: REDACTION_MARKER_ID });
  expect(read(masked)).toBeUndefined();
  const partial = changed();
  partial.snapshot.sharedState.sourceConsultation = { omissions: [{ iteration: 1 }] };
  expect(read(partial)).toBeUndefined();
  const withoutStart = changed();
  withoutStart.events.shift();
  expect(read(withoutStart)).toBeUndefined();
  const missing = changed();
  missing.events = missing.events.filter(
    (e: { type: string }) => e.type !== 'agentfootprint.agent.turn_end',
  );
  expect(read(missing)).toBeUndefined();
  expect(() => answerAccounts({ archivedParts: 'yes' as never })).toThrow(/archivedParts/);
});
