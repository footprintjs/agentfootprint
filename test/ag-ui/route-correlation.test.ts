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
    const incomplete: Array<string | undefined> = [];
    const observeIncomplete = observeRoutes(agUiSerializer(options), (_, route) =>
      incomplete.push(route.subagentRunId),
    );
    const off = runner.on('*', (native) => {
      if (native.type === routeName) {
        // A nested route whose turn_start was missed sees an open parent.
        const child = {
          ...native,
          meta: { ...native.meta, subflowPath: [...native.meta.subflowPath, 'child'] },
        };
        const raw = observeIncomplete(child).find((frame) => frame.type === 'CUSTOM');
        expect(raw?.subagentRunId).toBeDefined();
      } else observeIncomplete(native);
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
    expect(incomplete).toEqual([undefined, undefined]);
    for (const { native, envelope } of routes) {
      const path = JSON.stringify(native.meta.subflowPath);
      expect(starts.has(path)).toBe(true);
      expect(envelope.subagentRunId).toBe(starts.get(path));
      expect(envelope.metadata?.agentfootprint).toEqual({
        runtimeStageId: native.meta.runtimeStageId,
        subflowPath: native.meta.subflowPath,
      });
      expect(envelope.value).toEqual({
        chosen: native.payload.chosen,
        iterIndex: native.payload.iterIndex,
      });
    }
    const parent = 'prior/agent/0/parent';
    const toolCallId = 'prior/tool/0/parent';
    const mount = ['parent'];
    const reader = agUiSerializer({
      ...options,
      resume: {
        version: 1,
        runId: 'prior',
        interruptId: 'prior/interrupt/0/parent',
        call: { toolCallId, mount, client: false },
        rootAgent: false,
        scopes: [
          { mount: [], steps: [], calls: [] },
          {
            mount,
            subagentRunId: parent,
            name: 'parent',
            steps: [],
            calls: [{ toolCallId, client: false }],
          },
        ],
      },
    });
    const native = routes[0]!.native;
    const delivered: Array<string | undefined> = [];
    const restore = observeRoutes(reader, (_, frame) => delivered.push(frame.subagentRunId));
    const first = restore({
      ...native,
      meta: { ...native.meta, subflowPath: ['parent', 'missed-child'] },
    });
    expect(first.find((e) => e.type === 'CUSTOM')?.subagentRunId).toBe(parent);
    expect(delivered).toEqual([undefined]);
    const missed = agUiSerializer(options).event(routes[0]!.native);
    expect(missed).toContainEqual(expect.objectContaining({ type: 'CUSTOM', name: routeName }));
    expect(missed.find((event) => event.type === 'CUSTOM')).not.toHaveProperty('subagentRunId');
  });
});
