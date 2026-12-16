import { DatabaseSync } from 'node:sqlite';
import { createRecordGraph, explain, type RecordScope } from 'foottrace/cause';
import { inspectInputs } from '../../src/trace-toolpack/indexedCause/inputs.js';
import { it, expect } from 'vitest';
import { Agent, defineTool, inMemoryArtifacts } from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import {
  callTraceTool,
  indexRecordedCause,
  openIndexedCause,
  traceCauseTools,
  type RecordedCauseRef,
} from '../../src/doors/observe.js';

// Two bookends and 100 repeated scopes of 17 writes. The same keys and stage
// names repeat. Only the last occurrence can account for this decision.
function repeated(complete = true) {
  const address = { logRunId: 'recorded-run', drillPath: [] };
  const reads: Record<string, string[]> = {};
  const attention: Record<
    string,
    { kind: 'timeout'; reason: 'TIMEOUT_RECORDED'; evidence: string[] }[]
  > = {};
  const commitLog = Array.from({ length: 1702 }, (_, idx) => {
    const n = (idx - 1) % 17;
    const key =
      idx === 1701
        ? 'done'
        : n === 14
        ? 'timeout'
        : n === 15
        ? 'response'
        : n === 16
        ? 'answer'
        : 'extra';
    const runtimeStageId = key + '#' + idx;
    const readKeys = key === 'response' ? ['timeout'] : key === 'answer' ? ['response'] : [];
    reads[runtimeStageId] = readKeys;
    if (key === 'timeout')
      attention[runtimeStageId] = [
        { kind: 'timeout', reason: 'TIMEOUT_RECORDED', evidence: ['receipt:' + idx] },
      ];
    return {
      idx,
      stage: key,
      stageId: key,
      runtimeStageId,
      trace: [{ path: key, verb: 'set', readKeys }],
      overwrite: { [key]: 'private' },
      updates: {},
      redactedPaths: [],
    };
  });
  const scope: RecordScope = { address, commitLog, reads, controlDeps: {}, attention, complete };
  const graph = createRecordGraph([JSON.parse(JSON.stringify(scope))], {
    maxCommits: 1702,
    maxFields: 100000,
  });
  const at = (idx: number) =>
    graph.nodeId(address, {
      runtimeStageId: commitLog[idx]!.runtimeStageId,
      commitIdx: idx,
      key: commitLog[idx]!.stageId,
    });
  return { graph, at };
}

it('keeps an exact complete three-node walk at the last of 100 repeated decisions; an incomplete graph cannot borrow that verdict', async () => {
  for (const complete of [true, false]) {
    const { graph, at } = repeated(complete);
    const tools = traceCauseTools({ graph }, { includeBackward: true });
    const ask = async (idx: number) =>
      JSON.parse(await callTraceTool(tools, 'root_cause', { nodeId: at(idx) })).finding;
    const proof = await ask(1700);
    if (complete) {
      expect(proof.backward.confidence).toBe('complete');
      expect(proof.rootCause).toBe(at(1698));
      expect(proof.path).toEqual([at(1700), at(1699), at(1698)]);
      expect((await ask(1683)).rootCause).toBe(at(1681));
      expect(JSON.stringify(proof)).not.toContain('private');
    } else {
      expect(proof.backward.confidence).toBe('incomplete');
      expect(proof.rootCause).toBeUndefined();
    }
  }
});

it('keeps exact indexed edges within the default response ceiling, distinguishing denied and too-small reads', async () => {
  const db = new DatabaseSync(':memory:');
  const scope = { conversationId: 'bounded' };
  const store = inMemoryArtifacts();
  let ref: RecordedCauseRef | undefined;
  let recording: string | undefined;
  let diagnosis: ReturnType<typeof inspectInputs>;
  const agent = Agent.create({
    provider: mock({
      chunkDelayMs: 0,
      replies: [
        ...Array.from({ length: 3 }, (_, i) => ({
          toolCalls: [{ id: String(i), name: 'lookup', args: {} }],
        })),
        'Done.',
      ],
    }),
    model: 'mock',
    writeProvenance: 'reads-prefix',
    artifacts: {
      store,
      recordings: {
        layout: 'parts',
        onCauseReady: async (input) => {
          recording = input.ticket.ref;
          const saved = await indexRecordedCause(input, {
            db,
            inspectInputsOf: 'llmLatestContent',
          });
          if (saved.status === 'ready') {
            ref = saved.ref;
            diagnosis = saved.inputs;
          }
        },
      },
    },
  })
    .tool(
      defineTool({
        name: 'lookup',
        description: 'Lookup.',
        inputSchema: { type: 'object', properties: {} },
        execute: () => ({ text: 'private' }),
      }),
    )
    .build();
  try {
    await agent.run({ message: 'Read.', identity: scope });
    if (!recording || !ref) throw Error('missing filed index');
    const ticket = await store.head(scope, recording);
    if (!ticket) throw Error('missing ticket');
    let permitted = true;
    const reader = await openIndexedCause({ scope, db, ref, ticket, permit: () => permitted });
    if (reader.status !== 'ready') throw Error(reader.reason);
    const target = await reader.latestWriter('llmLatestContent');
    if (target.status !== 'ready') throw Error(target.reason);
    const { nodeId } = target;
    const { key, commitIdx, runtimeStageId } = JSON.parse(nodeId.slice('record:'.length));
    expect(diagnosis).toMatchObject({ key, commitIdx, runtimeStageId });
    expect(diagnosis!.noEarlierWrite).toContain('requestReplay');
    expect(diagnosis!.noEarlierWrite).not.toContain('history');
    const expected = await explain(reader.cause.graph, nodeId, {
      includeBackward: true,
      maxDepth: 6,
      maxNodes: 25,
      maxEdges: 100,
      maxCalls: 100,
      backward: { maxNodes: 20, maxCalls: 80, maxEdges: 80 },
    });
    const ask = async (maxChars?: number) =>
      callTraceTool(
        traceCauseTools(reader.cause, { includeBackward: true, ...(maxChars && { maxChars }) }),
        'root_cause',
        { nodeId },
      );
    const raw = await ask();
    expect(raw.length).toBeLessThanOrEqual(8000);
    const proof = JSON.parse(raw).finding;
    expect(proof.confidence).toBe('incomplete');
    expect(proof.rootCause).toBeUndefined();
    const edges = proof.backward.edges;
    expect(edges.length).toBeGreaterThan(0);
    expect(edges.length).toBeLessThan(expected.backward!.edges.length);
    expect(edges).toEqual(expected.backward!.edges.slice(0, edges.length));
    expect(proof.impact).toEqual(expected.impact);
    expect(proof.backward.gaps.map((g: { code: string }) => g.code)).toEqual([
      ...new Set(expected.backward!.gaps.map((g) => g.code)),
      'truncated',
    ]);
    expect(raw).not.toContain('private');
    expect(JSON.parse(await ask(512)).finding).toBeUndefined();
    permitted = false;
    expect(JSON.parse(await ask()).finding.backward.edges).toEqual([]);
  } finally {
    await agent.shutdown();
    db.close();
  }
});

it('binds a producer diagnosis to one occurrence and preserves missing earlier writes', () => {
  const write = (idx: number, path: string, ...readKeys: string[]) => ({
    idx,
    runtimeStageId: 'same#' + idx,
    trace: [{ path, readKeys }],
  });
  const log = [
    write(0, 'answer', 'stale'),
    write(1, 'known'),
    write(2, 'answer', 'missing', 'known', 'missing'),
    write(3, 'missing'),
  ];
  expect(inspectInputs(log, 'answer')).toEqual({
    key: 'answer',
    commitIdx: 2,
    runtimeStageId: 'same#2',
    noEarlierWrite: ['missing'],
  });
  expect(inspectInputs(log, 'other')).toBeUndefined();
  const duplicate = write(4, 'answer');
  duplicate.trace.push(...duplicate.trace);
  expect(inspectInputs([...log, duplicate], 'answer')).toBeUndefined();
  expect(inspectInputs([write(0, 'answer', ...Array(129).fill('key'))], 'answer')).toBeUndefined();
});
