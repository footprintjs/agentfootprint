import { FlowChartExecutor, flowChart } from 'footprintjs';
import { expect, it } from 'vitest';
import { InMemoryStore } from '../../store/index.js';
import { mountMemoryRead } from '../../wire/mountMemoryPipeline.js';
import { semanticPipeline } from '../semantic.js';

interface FixtureState {
  identity: { conversationId: string };
  turnNumber: number;
  contextTokensRemaining: number;
  messages: { role: 'user'; content: string }[];
  memoryInjection: unknown;
}

it.each([
  { remaining: 32, branch: 'skip-no-budget', includesRecall: false },
  { remaining: 4096, branch: 'pick', includesRecall: true },
])(
  'records $branch on the mounted semantic read',
  async ({ remaining, branch, includesRecall }) => {
    const store = new InMemoryStore();
    const identity = { conversationId: 'semantic-read-test' };
    await store.put(identity, {
      id: 'fixture',
      value: { role: 'user', content: 'Recall the colour vermilion.' },
      embedding: [1, 0],
      version: 1,
      createdAt: 1,
      updatedAt: 1,
      lastAccessedAt: 1,
      accessCount: 0,
    });
    const pipeline = semanticPipeline({
      store,
      embedder: { dimensions: 2, embed: async () => [1, 0] },
      reserveTokens: 64,
      minimumTokens: 100,
    });
    const seed = flowChart<FixtureState>(
      'Seed',
      (scope) => {
        scope.identity = identity;
        scope.turnNumber = 1;
        scope.contextTokensRemaining = remaining;
        scope.messages = [{ role: 'user', content: 'What colour?' }];
      },
      'seed',
    );
    const executor = new FlowChartExecutor(mountMemoryRead(seed, { pipeline }).build());
    await executor.run();
    const snapshot = executor.getSnapshot();
    const commits = snapshot?.subflowResults?.['sf-memory-read']?.treeContext.history;
    expect(commits?.some(({ runtimeStageId }) => runtimeStageId?.includes(branch))).toBe(true);
    expect(JSON.stringify(snapshot?.sharedState.memoryInjection ?? []).includes('vermilion')).toBe(
      includesRecall,
    );
  },
);
