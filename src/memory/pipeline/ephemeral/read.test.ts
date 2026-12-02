import { expect, it } from 'vitest';
import { flowChart, FlowChartExecutor } from 'footprintjs';
import { InMemoryStore } from '../../store/InMemoryStore.js';
import { mountMemoryRead, mountMemoryWrite } from '../../wire/mountMemoryPipeline.js';
import { ephemeralPipeline } from '../ephemeral.js';

it('records insufficient budget on the mounted read without persisting the turn', async () => {
  const store = new InMemoryStore();
  const identity = { tenant: 'test', conversationId: 'constrained' };
  await store.put(identity, {
    id: 'existing',
    value: { role: 'user', content: 'Pre-seeded fact' },
    version: 1,
    createdAt: 0,
    updatedAt: 0,
    lastAccessedAt: 0,
    accessCount: 0,
  });
  const pipeline = ephemeralPipeline({ store, reserveTokens: 30, minimumTokens: 26 });
  const host = flowChart(
    'Seed',
    (scope) => {
      scope.identity = identity;
      scope.turnNumber = 1;
      scope.contextTokensRemaining = 55;
      scope.newMessages = [{ role: 'user', content: 'Unstored turn' }];
    },
    'seed',
  );
  const reader = mountMemoryRead(host, { pipeline });
  expect(mountMemoryWrite(reader, { pipeline })).toBe(reader);

  const executor = new FlowChartExecutor(reader.build());
  await executor.run();
  const snapshot = executor.getSnapshot();
  const read = snapshot?.subflowResults?.['sf-memory-read'];
  expect(read?.treeContext.history.map(({ runtimeStageId }) => runtimeStageId)).toContain(
    'sf-memory-read/skip-no-budget#4',
  );
  expect(snapshot?.sharedState.memoryInjection).toEqual([]);
  expect((await store.list(identity)).entries.map(({ id }) => id)).toEqual(['existing']);
  expect(snapshot?.subflowResults?.['sf-memory-write']).toBeUndefined();
});
