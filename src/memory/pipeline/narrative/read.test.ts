import { FlowChartExecutor, flowChart } from 'footprintjs';
import { expect, it } from 'vitest';
import { InMemoryStore } from '../../store/index.js';
import { mountMemoryRead } from '../../wire/mountMemoryPipeline.js';
import { narrativePipeline } from '../narrative.js';

interface FixtureState {
  identity: { conversationId: string };
  turnNumber: number;
  contextTokensRemaining: number;
  memoryInjection: { role: 'system'; content: string }[];
}

it.each([
  {
    tokens: 4096,
    showRefs: false,
    branch: 'pick',
    paragraph: 'From earlier: Earlier note. Recent note.',
  },
  {
    tokens: 4096,
    showRefs: true,
    branch: 'pick',
    paragraph: 'From earlier: Earlier note (refs: msg-1-0). Recent note (refs: msg-2-0).',
  },
  {
    tokens: 32,
    showRefs: true,
    branch: 'skip-no-budget',
    paragraph: undefined,
  },
])(
  'records $branch when showRefs is $showRefs and $tokens tokens remain',
  async ({ tokens, showRefs, branch, paragraph }) => {
    const store = new InMemoryStore();
    const identity = { conversationId: 'narrative-read-test' };
    await store.putMany(identity, [
      {
        id: 'recent',
        value: { summary: 'Recent note', importance: 0.8, refs: ['msg-2-0'] },
        version: 1,
        createdAt: 2,
        updatedAt: 2,
        lastAccessedAt: 2,
        accessCount: 0,
      },
      {
        id: 'earlier',
        value: { summary: 'Earlier note', importance: 0.8, refs: ['msg-1-0'] },
        version: 1,
        createdAt: 1,
        updatedAt: 1,
        lastAccessedAt: 1,
        accessCount: 0,
      },
    ]);
    const pipeline = narrativePipeline({
      store,
      reserveTokens: 64,
      minimumTokens: 100,
      formatShowRefs: showRefs,
    });
    const seed = flowChart<FixtureState>(
      'Seed',
      (scope) => {
        scope.identity = identity;
        scope.turnNumber = 3;
        scope.contextTokensRemaining = tokens;
      },
      'seed',
    );
    const executor = new FlowChartExecutor(mountMemoryRead(seed, { pipeline }).build());
    await executor.run();
    const snapshot = executor.getSnapshot();
    const commits = snapshot?.subflowResults?.['sf-memory-read']?.treeContext.history;
    expect(commits?.some(({ runtimeStageId }) => runtimeStageId?.includes(branch))).toBe(true);
    const injected = snapshot?.sharedState.memoryInjection as
      | FixtureState['memoryInjection']
      | undefined;
    if (paragraph === undefined) {
      expect(injected).toEqual([]);
    } else {
      expect(injected).toHaveLength(1);
      expect(injected?.[0]?.role).toBe('system');
      expect(injected?.[0]?.content.split('\n\n').at(-1)).toBe(paragraph);
    }
  },
);
