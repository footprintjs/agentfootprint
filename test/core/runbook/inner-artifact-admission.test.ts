import { flowChart } from 'footprintjs';
import { expect, it } from 'vitest';
import { Agent, defineTool, inMemoryArtifacts, runbookAsTool } from '../../../src/index.js';
import type { AgentfootprintEvent } from '../../../src/events/registry.js';
import { enrollInnerArtifactStore } from '../../../src/doors/hosting.js';
import { recordRun } from '../../../src/observe.js';
import { mock } from '../../../src/providers.js';
import { openRecording } from '../../../src/trace-toolpack/openRecording.js';
import { checkerOf } from '../agent/fixtures/innerCalls.js';

const start = 'agentfootprint.stream.inner_tool_start';
const progress = 'agentfootprint.stream.tool_progress';
const end = 'agentfootprint.stream.inner_tool_end';

it.each([
  { wrapper: 'direct', revoke: false },
  { wrapper: 'direct', revoke: true },
  { wrapper: 'delegating', revoke: false },
  { wrapper: 'delegating', revoke: true },
] as const)(
  'checks current scoped authority after inline $wrapper runbook start delivery (revoke=$revoke)',
  async ({ wrapper, revoke }) => {
    const identity = { conversationId: 'read-fixture' };
    const store = inMemoryArtifacts();
    const { meta } = await store.put(identity, {
      kind: 'fixture/text',
      mediaType: 'text/plain',
      data: 'local sample',
    });
    const values: unknown[] = [];
    const timeline: string[] = [];
    let result: unknown;
    let refusal: string | undefined;
    let generation: object | undefined = {};
    const ingredient = defineTool<{ item: string }, string>({
      name: 'read_sample',
      description: 'Read an inert scoped sample.',
      inputSchema: {
        type: 'object',
        properties: { item: { type: 'string' } },
        required: ['item'],
      },
      wants: { item: 'fixture/text' },
      execute({ item }, ctx) {
        values.push(item);
        timeline.push('body');
        ctx.progress({ count: 1 });
        return item;
      },
    });
    const runbook = runbookAsTool({
      name: 'read_book',
      description: 'Run one scoped inner tool.',
      forwardInnerToolEvents: true,
      procedure: (tools) =>
        flowChart(
          'read',
          async () => {
            try {
              result = await tools.call('read_sample', { item: meta.ref }, { resolveWants: true });
            } catch (error) {
              refusal = String(error);
            }
          },
          'read',
        ).build(),
    });
    const outerTool =
      wrapper === 'direct'
        ? runbook
        : defineTool({
            name: 'read_book_wrapper',
            description: 'Delegate to the scoped runbook.',
            execute: (args, context) => runbook.execute(args, context),
          });
    const checker = checkerOf(() => ({ result: 'allow' }));
    enrollInnerArtifactStore(store, {
      checker,
      parent: outerTool,
      inner: ingredient,
      generation: () => generation,
      read(scope, ref, _address, admitRead) {
        admitRead();
        timeline.push('read');
        return store.get(scope, ref);
      },
    });
    const agent = Agent.create({
      model: 'mock',
      provider: mock({
        replies: [{ toolCalls: [{ id: 'outer', name: outerTool.schema.name, args: {} }] }, 'done'],
      }),
      artifacts: store,
      permissionChecker: checker,
    })
      .tools([outerTool, ingredient])
      .build();
    agent.on(start, () => {
      timeline.push('start');
      if (revoke) {
        generation = undefined;
        timeline.push('retired');
      }
    });
    const recorder = recordRun(agent);
    try {
      await agent.run({ message: 'Read the fixture.', identity });
      expect(timeline).toEqual(revoke ? ['read', 'start', 'retired'] : ['read', 'start', 'body']);
      expect(values).toEqual(revoke ? [] : ['local sample']);
      if (revoke) {
        expect(refusal).toContain('Current authority');
        expect(result).toBeUndefined();
      } else {
        expect(refusal).toBeUndefined();
        expect(result).toBe('local sample');
      }

      const recording = openRecording(JSON.parse(JSON.stringify(recorder.toRecording())));
      const events = recording.events?.filter(
        (event) => event.type === start || event.type === progress || event.type === end,
      );
      expect(events?.map((event) => event.type)).toEqual(
        revoke ? [start, end] : [start, progress, end],
      );
      const outer = recording.events?.find(
        (
          event,
        ): event is Extract<AgentfootprintEvent, { type: 'agentfootprint.stream.tool_start' }> =>
          event.type === 'agentfootprint.stream.tool_start',
      );
      expect(outer?.payload.toolName).toBe(outerTool.schema.name);
      const callOccurrenceKey = outer?.payload.callOccurrenceKey;
      expect(callOccurrenceKey).toHaveLength(5);
      const address = {
        toolName: 'read_sample',
        toolCallId: 'outer#inner-1',
        parentCallOccurrenceKey: callOccurrenceKey,
        innerSequence: 1,
        runId: outer?.meta.runId,
      };
      expect(events?.[0]?.payload).toMatchObject({ ...address, entered: false });
      expect(events?.at(-1)?.payload).toMatchObject({
        ...address,
        entered: !revoke,
        outcome: revoke ? 'refused' : 'returned',
      });
      expect(recording.snapshot.sharedState).toMatchObject({
        innerToolCalls: [
          {
            toolName: 'read_sample',
            entered: !revoke,
            ended: revoke ? 'refused' : 'returned',
            artifactReads: { issued: 1, returned: 1, redeemed: 1 },
            innerOccurrence: { callOccurrenceKey, runId: outer?.meta.runId, ordinal: 1 },
          },
        ],
      });
    } finally {
      recorder.stop();
      await agent.shutdown();
    }
  },
);
