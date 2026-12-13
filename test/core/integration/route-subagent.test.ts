import { expect, it } from 'vitest';
import { Agent } from '../../../src/core/Agent.js';
import { Sequence } from '../../../src/core-flow/Sequence.js';
import { Parallel } from '../../../src/core-flow/Parallel.js';
import { mock } from '../../../src/doors/providers.js';
import { agUiSerializer } from '../../../src/doors/ag-ui.js';
import type { AgentfootprintEvent } from '../../../src/events/registry.js';

function member() {
  return Agent.create({
    provider: mock({ reply: 'ok' }),
    model: 'mock',
    name: 'duplicate',
  }).build();
}

it.each(['parallel', 'sequence'])(
  'uses the actual mounted turn for %s siblings with the same display name',
  async (mode) => {
    const runner =
      mode === 'sequence'
        ? Sequence.create().step('a', member()).step('b', member()).build()
        : Parallel.create()
            .branch('a', member())
            .branch('b', member())
            .mergeWithFn(() => 'done')
            .build();
    const events: AgentfootprintEvent[] = [];
    runner.on('*', (e) => events.push(e));
    await runner.run({ message: 'go' });
    const starts = events.filter((e) => e.type === 'agentfootprint.agent.turn_start');
    const routes = events.filter((e) => e.type === 'agentfootprint.agent.route_decided');
    expect(starts).toHaveLength(2);
    expect(routes).toHaveLength(2);
    const serializer = agUiSerializer({ threadId: 'thread', runId: starts[0]!.meta.runId });
    const openings = events
      .flatMap((event) => serializer.event(event))
      .filter((frame) => frame.type === 'SUBAGENT_STARTED');
    expect(openings).toHaveLength(2);
    for (const start of starts) {
      const id = openings.find(
        (open) => open.metadata?.agentfootprint?.runtimeStageId === start.meta.runtimeStageId,
      )?.subagentRunId;
      expect(id).toBeDefined();
      const route = routes.find((e) => e.payload.subagentRunId === id);
      expect(route?.meta.subflowPath).toEqual(start.meta.subflowPath);
      expect(route?.meta.runId).toEqual(start.meta.runId);
    }
  },
);
