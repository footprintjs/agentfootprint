import { describe, expect, it } from 'vitest';
import { observeRoutes, run } from '../../examples/deploy/ag-ui-route-correlation.js';
import { agUiSerializer, type AgUiEvent } from '../../src/doors/ag-ui.js';
import { mock } from '../../src/doors/providers.js';
import type { AgentfootprintEventMap } from '../../src/events.js';
import { Agent, Parallel } from '../../src/index.js';

const routeName = 'agentfootprint.agent.route_decided';
type NativeRoute = AgentfootprintEventMap[typeof routeName];
type RouteEnvelope = Extract<AgUiEvent, { type: 'CUSTOM' }>;

describe('native route correlation through the public AG-UI serializer', () => {
  it('pairs routes with both subagent starts in the runnable example', async () => {
    const result = await run('check');
    expect(new Set(result.starts).size).toBe(2);
    expect(result.routes.map((route) => route.subagentRunId)).toEqual(result.starts);
  });

  it('binds parallel routes by branch and withholds attribution if the open was missed', async () => {
    const build = () =>
      Agent.create({
        id: 'reviewer',
        provider: mock({ reply: 'Checked.' }),
        model: 'mock',
      }).build();
    const runner = Parallel.create()
      .branch('left', build())
      .branch('right', build())
      .mergeWithFn(() => 'checked')
      .build();
    const options = { threadId: 'thread', runId: 'run' };
    const starts = new Map<string, string>();
    const routes: Array<{ native: NativeRoute; envelope: RouteEnvelope }> = [];
    const observe = observeRoutes(agUiSerializer(options), (native, envelope) =>
      routes.push({ native, envelope }),
    );
    const off = runner.on('*', (native) => {
      for (const frame of observe(native)) {
        if (frame.type === 'SUBAGENT_STARTED') {
          starts.set(
            JSON.stringify(frame.metadata?.agentfootprint?.subflowPath),
            frame.subagentRunId,
          );
        }
      }
    });
    try {
      await runner.run('check');
    } finally {
      off();
    }
    expect(new Set(starts.values()).size).toBe(2);
    expect(routes).toHaveLength(2);
    for (const { native, envelope } of routes) {
      expect(envelope.subagentRunId).toBe(starts.get(JSON.stringify(native.meta.subflowPath)));
      expect(envelope.metadata?.agentfootprint).toEqual({
        runtimeStageId: native.meta.runtimeStageId,
        subflowPath: native.meta.subflowPath,
      });
      expect(envelope.value).toEqual({
        chosen: native.payload.chosen,
        iterIndex: native.payload.iterIndex,
      });
    }
    const missed = agUiSerializer(options).event(routes[0]!.native);
    expect(missed).toContainEqual(expect.objectContaining({ type: 'CUSTOM', name: routeName }));
    expect(missed.find((event) => event.type === 'CUSTOM')).not.toHaveProperty('subagentRunId');
  });
});
