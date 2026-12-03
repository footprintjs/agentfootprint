import type { StageSnapshot } from 'footprintjs/advanced';
import { createRecordGraph } from 'foottrace/cause';
import { expect, it, vi } from 'vitest';

import { Agent, inMemoryArtifacts } from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import { readLogAddress } from '../../src/recorders/observability/recordingParts/invocations.js';
import * as savedReader from '../../src/recorders/observability/recordingParts/open.js';
import type {
  SavedInvocation,
  SavedRecording,
} from '../../src/recorders/observability/recordingParts/open.js';
import { inProcessHost } from './testHost.js';
import { memorySessions } from '../../src/hosting/memorySessions.js';
import { standingAgent } from '../../src/hosting/standingAgent.js';
import type { HostedCompletedAgentTurn } from '../../src/hosting/standingAgent/completedTurn.js';

const unknownChild = { gaps: ['subflow-evidence-unavailable'] };
const { nodeId } = createRecordGraph([]);

async function readFixtureNode(
  saved: SavedRecording,
  turn: HostedCompletedAgentTurn,
  invocation: SavedInvocation,
) {
  const raw = await saved.readInvocation(invocation.key);
  if (raw.status !== 'ready') throw Error('Expected a saved invocation for the fixture');
  const scope = (raw.result as { treeContext?: { logAddress?: unknown; history?: unknown[] } })
    ?.treeContext;
  const address = readLogAddress(scope?.logAddress);
  const last = scope?.history?.at(-1) as { runtimeStageId?: string } | undefined;
  if (!address || !last?.runtimeStageId) throw Error('Expected an addressed saved child');
  return turn.node(nodeId(address, { runtimeStageId: last.runtimeStageId }), address);
}

it.each([true, { layout: 'whole', packed: true }, { layout: 'parts', packed: true }] as const)(
  'selects one admitted saved child through the real host (%j)',
  async (recordings) => {
    const agent = Agent.create({
      provider: mock({ reply: 'Done.' }),
      model: 'mock',
      artifacts: { store: inMemoryArtifacts(), recordings },
    }).build();
    const host = inProcessHost();
    const request = { sessionId: 'child-recording', headers: { authorization: 'Bearer fixture' } };
    let completed: HostedCompletedAgentTurn | undefined;
    const door = await standingAgent({
      agent,
      sessions: memorySessions(),
      host,
      identity: { verify: async () => ({ userId: 'child-owner' }) },
      onCompletedTurn: (turn) => {
        completed = turn;
      },
    });
    const open = savedReader.openSavedRecording;
    let original: SavedRecording | undefined;
    let mode:
      | 'complete'
      | 'incomplete'
      | 'absent'
      | 'withheld'
      | 'changed'
      | 'wrong-run'
      | 'wrong-subflow' = 'complete';
    let selectedKey: string | undefined;
    const invocationsRead = vi.fn<(key: string) => void>();
    const spy = vi.spyOn(savedReader, 'openSavedRecording').mockImplementation(async (...args) => {
      const saved = await open(...args);
      if (saved.status !== 'ready') return saved;
      original = saved;
      return {
        ...saved,
        snapshotRunId: mode === 'wrong-run' ? 'foreign-run' : saved.snapshotRunId,
        complete: saved.complete && mode !== 'incomplete' && mode !== 'withheld',
        invocations:
          mode === 'absent'
            ? saved.invocations.filter(({ key }) => key !== selectedKey)
            : saved.invocations,
        async readRoot(options) {
          const root = await saved.readRoot(options);
          if (mode !== 'withheld' || root.status !== 'ready') return root;
          return {
            status: 'ready',
            recording: {
              ...root.recording,
              snapshot: {
                ...root.recording.snapshot,
                subflowEvidenceGap: 'retained-child-evidence-withheld',
              },
            },
          };
        },
        async readInvocation(key, options) {
          invocationsRead(key);
          if (mode === 'changed') return { status: 'unavailable', reason: 'part-changed' };
          const child = await saved.readInvocation(key, options);
          return mode === 'wrong-subflow' && child.status === 'ready'
            ? { ...child, invocation: { ...child.invocation, subflowId: 'foreign-subflow' } }
            : child;
        },
      };
    });

    try {
      await host.deliver({ input: 'Evidence', ...request });
      if (!completed) throw Error('Expected completed turn');
      const live = await completed.forRequest(() => request);
      const saved = await completed.forRequest(() => request, 'saved');
      if (!live || !saved) throw Error('Expected both authorized sources');
      const rootNode = completed.node('root-node');
      const root = await agent.why(rootNode, saved);
      expect(root).toEqual(await agent.why(rootNode, live));
      expect(invocationsRead).not.toHaveBeenCalled();

      const fixture = original;
      if (!fixture?.complete) throw Error('Expected structurally complete saved recording');
      const [pick, sibling] = fixture.invocations.filter((item) => item.recorded);
      if (!pick || !sibling) throw Error('Expected at least two native child occurrences');
      selectedKey = pick.key;
      const node = await readFixtureNode(fixture, completed, pick);
      const siblingNode = await readFixtureNode(fixture, completed, sibling);

      const savedReport = await agent.why(node, saved);
      expect(savedReport).toEqual(await agent.why(node, live));
      expect(savedReport).toMatchObject({
        runId: completed.runId,
        gaps: expect.arrayContaining(['cause-incomplete']),
      });
      expect(invocationsRead).toHaveBeenCalledExactlyOnceWith(pick.key);

      invocationsRead.mockClear();
      const savedRoot = await fixture.readRoot();
      if (savedRoot.status !== 'ready') throw Error('Expected the saved root');
      const snapshot = savedRoot.recording.snapshot;
      const rootAddress = readLogAddress(snapshot.logAddress);
      if (!rootAddress) throw Error('Expected an addressed saved root');

      const compareStages = async (
        address: NonNullable<ReturnType<typeof readLogAddress>>,
        tree: StageSnapshot | undefined,
        history: readonly { runtimeStageId: string }[],
      ) => {
        const ids = new Set(history.map(({ runtimeStageId }) => runtimeStageId));
        const pending = tree === undefined ? [] : [tree];
        while (pending.length > 0) {
          const stage = pending.pop()!;
          if (stage.runtimeStageId !== undefined) ids.add(stage.runtimeStageId);
          if (stage.next !== undefined) pending.push(stage.next);
          pending.push(...(stage.children ?? []));
        }
        for (const runtimeStageId of ids) {
          const current = completed!.node(nodeId(address, { runtimeStageId }), address);
          expect(await agent.why(current, saved), runtimeStageId).toEqual(
            await agent.why(current, live),
          );
        }
        return ids.size;
      };

      expect(
        await compareStages(rootAddress, snapshot.executionTree, snapshot.commitLog),
      ).toBeGreaterThan(0);
      let childStages = 0;
      for (const invocation of fixture.invocations.filter(({ recorded }) => recorded)) {
        const stored = await fixture.readInvocation(invocation.key);
        if (stored.status !== 'ready') throw Error('Expected the saved child');
        const context = (
          stored.result as {
            treeContext?: {
              logAddress: unknown;
              history: readonly { runtimeStageId: string }[];
              stageContexts: StageSnapshot;
            };
          }
        ).treeContext;
        const address = readLogAddress(context?.logAddress);
        if (!context || !address) throw Error('Expected an addressed saved child');
        childStages += await compareStages(address, context.stageContexts, context.history);
      }
      expect(childStages).toBeGreaterThan(2);

      invocationsRead.mockClear();
      mode = 'incomplete';
      // The matching index row, root, part and child address are still available.
      expect(await agent.why(node, saved)).toEqual(unknownChild);
      expect(await agent.why(rootNode, saved)).toEqual(root);
      expect(invocationsRead).not.toHaveBeenCalled();

      mode = 'absent';
      const absent = await agent.why(node, saved);
      mode = 'withheld';
      const withheld = await agent.why(node, saved);
      expect(absent).toEqual(unknownChild);
      expect(JSON.stringify(withheld)).toBe(JSON.stringify(absent));
      expect(invocationsRead).not.toHaveBeenCalled();

      mode = 'complete';
      const wrongAncestor = {
        ...node,
        logAddress: {
          ...node.logAddress,
          drillPath: ['unrelated#0', ...node.logAddress.drillPath],
        },
      };
      expect(await agent.why(wrongAncestor, saved)).toEqual(unknownChild);
      expect(invocationsRead).not.toHaveBeenCalled();

      mode = 'wrong-run';
      expect(await agent.why(node, saved)).toEqual(unknownChild);
      expect(invocationsRead).not.toHaveBeenCalled();

      mode = 'wrong-subflow';
      expect(await agent.why(node, saved)).toEqual(unknownChild);
      expect(invocationsRead).toHaveBeenCalledExactlyOnceWith(pick.key);

      invocationsRead.mockClear();
      mode = 'changed';
      expect(await agent.why(node, saved)).toEqual(unknownChild);
      expect(invocationsRead).toHaveBeenCalledExactlyOnceWith(pick.key);

      invocationsRead.mockClear();
      mode = 'complete';
      expect(await agent.why(siblingNode, saved)).toEqual(await agent.why(siblingNode, live));
      expect(invocationsRead).toHaveBeenCalledExactlyOnceWith(sibling.key);
    } finally {
      spy.mockRestore();
      await door.close();
    }
  },
);
