/** 138 — Find a saved answer's writer in a server-owned SQLite index. */
import { DatabaseSync } from 'node:sqlite';
import {
  Agent,
  bindArtifacts,
  inMemoryArtifacts,
  type ArtifactRef,
  type ArtifactScope,
  type ArtifactStore,
} from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import {
  callTraceTool,
  indexRecordedCause,
  openIndexedCause,
  openSavedRecording,
  traceCauseTools,
  type RecordedCauseDatabase,
  type RecordedCauseRef,
} from '../../src/doors/observe.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/138-indexed-recorded-cause',
  title: 'Read indexed dependencies of a saved answer',
  group: 'features',
  description:
    'Store a bounded root commit index and ask a backward question from an authorized recording.',
  defaultInput: null,
  providerSlots: [],
  tags: ['features', 'debugging', 'observability'],
};

export async function run() {
  // This example has one private conversation, one grant and one recording.
  const db = new DatabaseSync(':memory:');
  const store = inMemoryArtifacts();
  const scope = { conversationId: 'example' };
  const grant = { current: true };
  // #region save-cause
  const receipts = new Map<ArtifactRef, RecordedCauseRef>();
  const agent = Agent.create({
    model: 'mock',
    provider: mock({ reply: 'Example answer.' }),
    writeProvenance: 'reads-prefix',
    artifacts: {
      store,
      recordings: {
        layout: 'parts',
        async onCauseReady(input) {
          const saved = await indexRecordedCause(input, {
            db,
            inspectInputsOf: 'llmLatestContent',
          });
          // saved.inputs, when present, belongs only in the producer's private diagnostics.
          if (saved.status === 'ready') receipts.set(input.ticket.ref, saved.ref);
        },
      },
    },
  }).build();
  // #endregion save-cause
  try {
    await agent.run({ message: 'Give me an example.', identity: scope });
    const [recording] = receipts.keys();
    if (!recording) throw Error('No eligible recording.');
    const ref = receipts.get(recording);
    if (!ref) return { status: 'unavailable' };
    return await readCause({ db, ref, recording, scope, store, grant });
  } finally {
    grant.current = false;
    db.close();
    await agent.shutdown();
  }
}

// #region read-cause
export async function readCause(host: {
  store: ArtifactStore;
  scope: ArtifactScope;
  recording: ArtifactRef;
  ref: RecordedCauseRef;
  db: RecordedCauseDatabase;
  grant: { readonly current: boolean };
}) {
  const { store, scope, recording, ref, db, grant } = host;
  if (!grant.current) return { status: 'unavailable' };
  const ticket = structuredClone(await store.head(scope, recording));
  if (!ticket || ticket.ref !== recording) return { status: 'unavailable' };
  const permitted = () =>
    grant.current && (ticket.expiresAt === undefined || Date.now() < ticket.expiresAt);
  const source = await openSavedRecording(bindArtifacts(store, scope), recording);
  if (source.status !== 'ready' || (await source.checkParts()).status !== 'ready')
    return { status: 'unavailable' };
  const opened = await openIndexedCause({
    db,
    ref,
    scope,
    ticket,
    permit: permitted,
  });
  if (opened.status !== 'ready') return opened;
  const target = await opened.latestWriter('llmLatestContent');
  if (target.status !== 'ready') return target;
  const tools = traceCauseTools(opened.cause, {
    includeBackward: true,
    maxChars: 16000,
    maxNodes: 10,
    maxEdges: 12,
    maxDepth: 3,
  });
  const result = await callTraceTool(tools, 'root_cause', { nodeId: target.nodeId });
  if ((await source.checkParts()).status !== 'ready') return { status: 'unavailable' };
  const current = await store.head(scope, recording);
  if (
    !current ||
    current.ref !== recording ||
    current.kind !== ticket.kind ||
    current.mediaType !== ticket.mediaType ||
    current.pointer !== undefined ||
    current.digest !== ticket.digest ||
    current.bytes !== ticket.bytes ||
    current.origin?.runId !== ticket.origin?.runId ||
    current.expiresAt !== ticket.expiresAt ||
    !permitted()
  )
    return { status: 'unavailable' };
  return JSON.parse(result);
}
// #endregion read-cause

if (isCliEntry(import.meta.url))
  run()
    .then(printResult)
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
