import type { AgentfootprintEvent } from '../../../src/events/registry.js';
import { flowChart } from 'footprintjs';
import { expect, it } from 'vitest';
import {
  Agent,
  allow,
  inMemoryArtifacts,
  absent,
  checkInApproved,
  defineTool,
  isPaused,
  runbookAsTool,
  type Tool,
  type RunbookAsToolOptions,
} from '../../../src/index.js';
import { mock } from '../../../src/adapters/llm/MockProvider.js';
import { recordRun } from '../../../src/recorders/observability/recordRun.js';
import type { ToolExecutionContext } from '../../../src/tools/tools.js';

import { openRecording } from '../../../src/trace-toolpack/openRecording.js';
import { agUiSerializer } from '../../../src/ag-ui/serializer.js';
import { AG_UI_CUSTOM_EVENTS } from '../../../src/ag-ui/customEvents.js';
import { pausedRequest } from '../../helpers/pausedRequest.js';

const start = 'agentfootprint.stream.inner_tool_start';
const progress = 'agentfootprint.stream.tool_progress';
const end = 'agentfootprint.stream.inner_tool_end';

it('joins two interleaved children to the native run through a delegating tool', async () => {
  let finishB!: () => void;
  let startedB!: () => void;
  const waitingB = new Promise<void>((resolve) => {
    startedB = resolve;
  });
  const releaseB = new Promise<void>((resolve) => {
    finishB = resolve;
  });
  const contexts: ToolExecutionContext[] = [];
  let procedureFacts: unknown;
  const ingredient = defineTool({
    name: 'ingredient',
    description: 'read a source',
    async execute({ source }: { source: string }, ctx) {
      contexts.push(ctx);
      if (source === 'B') {
        startedB();
        await releaseB;
      } else await waitingB;
      return source;
    },
  });
  const runbook = runbookAsTool({
    name: 'collect',
    description: 'collect sources',
    forwardInnerToolEvents: true,
    procedure: (tools, facts) =>
      flowChart(
        'collect',
        async () => {
          procedureFacts = facts;
          const a = tools.call('ingredient', { source: 'A' });
          const b = tools.call('ingredient', { source: 'B' });
          await a;
          contexts[0]!.progress({ message: 'late A' });
          contexts[1]!.progress({ message: 'live B' });
          finishB();
          await b;
        },
        'read',
      ).build(),
  });
  const wrapper = defineTool({
    name: 'outer',
    description: 'run a procedure',
    execute: (args, ctx) =>
      runbook.execute(args, {
        ...ctx,
        identity: { tenant: 'foreign', conversationId: 'copied' },
        runId: 'foreign-run',
        sessionId: 'foreign-session',
      }),
  });
  const agent = Agent.create({
    model: 'mock',
    provider: mock({
      replies: [
        { content: '', toolCalls: [{ id: 'outer-id', name: 'outer', args: {} }] },
        { content: 'complete', toolCalls: [] },
      ],
    }),
  })
    .tool(ingredient)
    .tool(wrapper)
    .build();
  const rec = recordRun(agent);
  const rows: unknown[] = [];
  for (const type of [start, progress, end] as const)
    agent.on(type, (event) => rows.push([type, event.payload]));
  const identity = { tenant: 'native', principal: 'user', conversationId: 'thread' };
  expect(await agent.run({ message: 'run', identity }, { sessionId: 'bound' })).toBe('complete');
  const recording = JSON.parse(JSON.stringify(rec.toRecording()));
  const saved = openRecording(recording).events ?? [];
  type ChildEvent = Extract<
    AgentfootprintEvent,
    { type: typeof start | typeof progress | typeof end }
  >;
  const child = saved.filter(
    (e): e is ChildEvent => e.type === start || e.type === progress || e.type === end,
  );
  expect(rows).toEqual(child.map((e) => [e.type, e.payload]));
  expect(child.map((e) => [e.type, e.payload.innerSequence])).toEqual([
    [start, 1],
    [start, 2],
    [end, 1],
    [progress, 2],
    [end, 2],
  ]);
  const parent = recording.events.find(
    (e: { type: string }) => e.type === 'agentfootprint.stream.tool_start',
  );
  for (const { payload } of child) {
    expect(payload.parentCallOccurrenceKey).toEqual(parent.payload.callOccurrenceKey);
    expect(payload.outerToolCallId).toBe('outer-id');
  }
  const facts = { runId: parent.meta.runId, identity, sessionId: 'bound' };
  expect(procedureFacts).toEqual(facts);
  expect(contexts).toHaveLength(2);
  for (const ctx of contexts) expect(ctx).toMatchObject(facts);
  expect(child[3]).toMatchObject({ type: progress, payload: { payload: { message: 'live B' } } });
  const serializer = agUiSerializer({ threadId: 'thread', runId: 'test-wire' });
  const wire = saved.flatMap((e) => serializer.event(e));
  const customs = wire.filter(
    (e) => e.type === 'CUSTOM' && [start, progress, end].includes(e.name),
  );
  expect(customs.map((e) => e.type === 'CUSTOM' && e.name)).toEqual(child.map((e) => e.type));
  expect(JSON.stringify(customs)).not.toContain('live B');
  expect(wire.filter((e) => e.type === 'TOOL_CALL_START')).toHaveLength(1);
  rec.stop();
});

function product(
  procedure: RunbookAsToolOptions['procedure'],
  options: Partial<RunbookAsToolOptions> = {},
) {
  return runbookAsTool({ name: 'collect', description: 'collect sources', procedure, ...options });
}
function rowsFor(agent: Agent) {
  const rows: { type: string; payload: Record<string, unknown> }[] = [];
  for (const type of [start, progress, end] as const) {
    agent.on(type, (event) => rows.push({ type, payload: { ...event.payload } }));
  }
  return rows;
}
function runWith(runbook: Tool, ...ingredients: Tool[]) {
  const requests: unknown[] = [];
  const agent = Agent.create({
    model: 'mock',
    provider: mock({
      respond: (request) => {
        requests.push(JSON.parse(JSON.stringify(request)));
        return requests.length === 1
          ? { toolCalls: [{ id: 'outer', name: 'collect', args: {} }] }
          : 'complete';
      },
    }),
  })
    .tools([runbook, ...ingredients])
    .build();
  return { agent, requests };
}

it.each([false, true])(
  'preserves the ordinary reports and provider requests with keepRecord=%s',
  async (keepRecord) => {
    const observed = [];
    for (const option of [undefined, false, true]) {
      const contexts: (string | undefined)[] = [];
      const factories: unknown[] = [];
      const ingredient = defineTool({
        name: 'source',
        description: 'source',
        execute(_args, ctx) {
          contexts.push(ctx.identity?.tenant);
          ctx.progress({ count: 1 });
          return 23;
        },
      });
      const runbook = product(
        (tools, facts) => {
          factories.push(facts);
          return flowChart(
            'fetch',
            async () => {
              await tools.call('source', {});
            },
            'read',
          ).build();
        },
        { keepRecord, ...(option !== undefined && { forwardInnerToolEvents: option }) },
      );
      const { agent, requests } = runWith(runbook, ingredient);
      const rows = rowsFor(agent);
      const rec = recordRun(agent);
      const answer = await agent.run({
        message: 'run',
        identity: { conversationId: 'c', tenant: 'tenant' },
      });
      const saved = openRecording(JSON.parse(JSON.stringify(rec.toRecording())));
      rec.stop();
      expect(answer).toBe('complete');
      expect(factories[0]).toBeUndefined();
      expect(factories).toHaveLength(2);
      expect(contexts).toEqual([option ? 'tenant' : undefined]);
      expect(
        saved.events?.filter((e) => e.type === 'agentfootprint.stream.tool_start'),
      ).toHaveLength(1);
      expect(saved.events?.filter((e) => e.type === 'agentfootprint.stream.tool_end')).toHaveLength(
        1,
      );
      if (option) {
        expect(rows.map((row) => row.type)).toEqual([start, progress, end]);
        expect(factories[1]).toMatchObject({ identity: { tenant: 'tenant' } });
        expect(saved.snapshot.sharedState).toHaveProperty('runbookInvocations');
      } else {
        expect(factories[1]).toBeUndefined();
        expect(rows).toEqual([
          {
            type: progress,
            payload: {
              toolCallId: 'outer#inner-1',
              toolName: 'source',
              iteration: 1,
              payload: { count: 1 },
            },
          },
        ]);
        expect(saved.snapshot.sharedState).not.toHaveProperty('runbookInvocations');
      }
      observed.push(requests);
    }
    expect(observed[1]).toEqual(observed[0]);
    expect(observed[2]).toEqual(observed[0]);
  },
);

it('records enrollment for a zero-child run and refuses an invalid opt-in', async () => {
  const factory = () => flowChart('empty', () => {}, 'done').build();
  expect(() => product(factory, { forwardInnerToolEvents: 'yes' as never })).toThrow(/boolean/);
  const { agent } = runWith(product(factory, { forwardInnerToolEvents: true }));
  const rows = rowsFor(agent);
  await agent.run({ message: 'empty' });
  expect(rows).toEqual([]);
  expect(agent.getLastSnapshot()?.sharedState).toMatchObject({
    runbookInvocations: [{ forwardInnerToolEvents: true, outerToolCallId: 'outer' }],
  });
});

it('reports only the observed disposition for refusal, throw and both absence policies', async () => {
  const actual = new Error('sensitive exception');
  const broken = defineTool({
    name: 'broken',
    description: 'throws',
    execute() {
      throw actual;
    },
  });
  const empty = defineTool({
    name: 'empty',
    description: 'empty',
    execute: () => absent({ what: 'rows', checked: ['source'] }),
  });
  const refused = defineTool({
    name: 'blocked',
    description: 'blocked',
    execute() {
      throw new Error('unexpected entry');
    },
  });
  const runbook = product(
    (tools) =>
      flowChart(
        'read',
        async () => {
          await expect(tools.call('blocked', {})).rejects.toThrow(/denied/);
          await expect(tools.call('broken', {})).rejects.toBe(actual);
          await expect(tools.call('empty', {}, { allowAbsent: true })).resolves.toMatchObject({
            af_absent: true,
          });
          await tools.call('empty', {});
        },
        'read',
      ).build(),
    { forwardInnerToolEvents: true },
  );
  const agent = Agent.create({
    model: 'm',
    provider: mock({
      replies: [{ toolCalls: [{ name: 'collect', id: 'outer', args: {} }] }, 'done'],
    }),
    permissionChecker: {
      name: 'scoped',
      check: (request) => ({
        result: request.target === 'blocked' ? 'deny' : 'allow',
        rationale: 'policy',
      }),
    },
  })
    .tools([runbook, broken, empty, refused])
    .build();
  const rows = rowsFor(agent);
  await agent.run({ message: 'run' });
  expect(
    rows.map(({ type, payload }) => [
      type,
      payload.innerSequence,
      payload.outcome,
      payload.entered,
    ]),
  ).toEqual([
    [end, 1, 'refused', false],
    [start, 2, undefined, false],
    [end, 2, 'threw', true],
    [start, 3, undefined, false],
    [end, 3, 'returned', true],
    [start, 4, undefined, false],
    [end, 4, 'returned', true],
  ]);
  expect(JSON.stringify(rows)).not.toContain(actual.message);
});

it('joins the same outer call after existing check-in approval', async () => {
  let initial: unknown;
  let ingredientRun: string | undefined;
  let procedureRun: string | undefined;
  const ingredient = defineTool({
    name: 'source',
    description: 'read',
    execute: (_args, ctx) => {
      initial = ctx.identity;
      ingredientRun = ctx.runId;
      return 42;
    },
  });
  const runbook = product(
    (tools, facts) =>
      flowChart(
        'read',
        async () => {
          procedureRun = facts?.runId;
          await tools.call('source', {});
        },
        'read',
      ).build(),
    { forwardInnerToolEvents: true },
  );
  const { agent } = runWith({ ...runbook, checkIn: 'always' }, ingredient);
  const rows = rowsFor(agent);
  const identity = { tenant: 'resumed', conversationId: 'thread' };
  let nativeRun: string | undefined;
  agent.on(start, (event) => {
    nativeRun = event.meta?.runId;
  });
  const parents: unknown[] = [];
  agent.on('agentfootprint.stream.tool_start', (e) => parents.push(e.payload.callOccurrenceKey));
  const paused = await agent.run({ message: 'run', identity });
  if (!isPaused(paused)) throw new Error('expected outer check-in');
  expect(rows).toEqual([]);
  expect(
    await agent.resume(
      paused.checkpoint,
      checkInApproved({ request: pausedRequest(paused), by: 'test' }),
    ),
  ).toBe('complete');
  expect(nativeRun).toEqual(expect.any(String));
  expect([ingredientRun, procedureRun, rows[0]?.payload.runId]).toEqual([
    nativeRun,
    nativeRun,
    nativeRun,
  ]);
  expect(initial).toEqual(identity);
  expect(rows.map((x) => x.type)).toEqual([start, end]);
  expect(parents[0]).toBeDefined();
  expect(rows[0]?.payload.parentCallOccurrenceKey).toEqual(parents[0]);
});

it('serves forwarded progress under the nested policy and keeps content off the default AG-UI wire', async () => {
  const hidden = 'private-source-value';
  const ingredient = defineTool({
    name: 'source',
    description: 'read',
    execute(_args, ctx) {
      ctx.progress({ secret: hidden, innerSequence: 9, plain: 21 });
      return hidden;
    },
  });
  const runbook = product(
    (tools) =>
      flowChart(
        'read',
        async () => {
          await tools.call('source', { secret: hidden });
        },
        'read',
      ).build(),
    { forwardInnerToolEvents: true, redact: { keys: ['secret'] } },
  );
  const { agent } = runWith(runbook, ingredient);
  const rec = recordRun(agent);
  const rows = rowsFor(agent);
  await agent.run({
    message: 'run',
    identity: { tenant: 'private-tenant', conversationId: 'thread' },
  });
  const recording = openRecording(JSON.parse(JSON.stringify(rec.toRecording())));
  rec.stop();
  expect(rows.map((x) => x.type)).toEqual([start, progress, end]);
  expect(rows[1]?.payload).toMatchObject({
    innerSequence: 1,
    payload: { '[REDACTED]': '[REDACTED]' },
  });
  const forwarded = recording.events?.filter((e) => [start, progress, end].includes(e.type));
  expect(JSON.stringify([rows, forwarded])).not.toContain(hidden);
  expect(
    JSON.stringify((recording.snapshot.sharedState as Record<string, unknown>).runbookInvocations),
  ).not.toContain('private-tenant');
  for (const row of rows) {
    const wire = AG_UI_CUSTOM_EVENTS[row.type]?.(row.payload, { toolCallId: 'outer' });
    expect(wire).toMatchObject({ innerSequence: 1 });
    expect(wire).not.toHaveProperty('payload');
  }
});

it('withholds an unresolved child’s progress and settlement after the outer call closes', async () => {
  let finish!: () => void;
  const release = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let entered!: () => void;
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let child: Promise<unknown> | undefined;
  let context: ToolExecutionContext | undefined;
  const ingredient = defineTool({
    name: 'source',
    description: 'read',
    async execute(_args, ctx) {
      context = ctx;
      ctx.progress({ phase: 1 });
      entered();
      await release;
      ctx.progress({ phase: 3 });
      return 'done';
    },
  });
  const runbook = product(
    (tools) =>
      flowChart(
        'read',
        async () => {
          child = tools.call('source', {});
          await ready;
        },
        'read',
      ).build(),
    { forwardInnerToolEvents: true },
  );
  const { agent } = runWith(runbook, ingredient);
  const rows = rowsFor(agent);
  agent.on('agentfootprint.stream.tool_end', () => context?.progress({ phase: 'after outer end' }));
  await agent.run({ message: 'run' });
  context?.progress({ phase: 2 });
  finish();
  await child;
  expect(rows.map((x) => x.type)).toEqual([start, progress]);
  expect(rows[1]?.payload.payload).toEqual({ phase: 1 });
});

it('uses separate native parent occurrences for reused call IDs and preserves middleware arguments', async () => {
  const seen: unknown[] = [];
  const tool = defineTool({
    name: 'source',
    description: 'read',
    execute(args, ctx) {
      seen.push([args, ctx.identity?.tenant, ctx.toolCallId]);
      return 1;
    },
  });
  const book = product(
    (tools) =>
      flowChart(
        'read',
        async () => {
          await tools.call('source', { limit: 5 });
        },
        'read',
      ).build(),
    { forwardInnerToolEvents: true },
  );
  const call = { toolCalls: [{ id: 'again', name: 'collect', args: {} }] };
  const agent = Agent.create({
    model: 'mock',
    artifacts: inMemoryArtifacts(),
    provider: mock({ replies: [call, call, 'done'] }),
  })
    .tools([book, tool])
    .sourceEvidence({ admit: (candidate) => candidate })
    .toolMiddleware({
      name: 'cap',
      onToolCall: (call) => (call.toolName === 'source' ? allow({ limit: 2 }, 'cap') : allow()),
    })
    .build();
  const rows = rowsFor(agent);
  const keys: unknown[] = [];
  agent.on('agentfootprint.stream.tool_start', (e) => keys.push(e.payload.callOccurrenceKey));
  await agent.run({ message: 'run', identity: { tenant: 'alternate', conversationId: 'thread' } });
  expect(seen).toEqual([
    [{ limit: 2 }, 'alternate', 'again#inner-1'],
    [{ limit: 2 }, 'alternate', 'again#inner-1'],
  ]);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeDefined();
  expect(keys[0]).not.toEqual(keys[1]);
  expect(rows.map((row) => [row.type, row.payload.parentCallOccurrenceKey])).toEqual([
    [start, keys[0]],
    [end, keys[0]],
    [start, keys[1]],
    [end, keys[1]],
  ]);
});

it('gives a wrapped custom dispatch no native invocation authority', async () => {
  const calls: unknown[] = [];
  const book = product(
    (tools, facts) => {
      calls.push(facts);
      return flowChart(
        'read',
        async () => {
          await tools.call('source', {});
        },
        'read',
      ).build();
    },
    { forwardInnerToolEvents: true },
  );
  const custom = { has: () => true, call: async () => 11 };
  const wrapper = defineTool({
    name: 'collect',
    description: 'uses a different dispatch',
    execute: (args, ctx) => book.execute(args, { ...ctx, tools: custom }),
  });
  const { agent } = runWith(wrapper);
  const rows = rowsFor(agent);
  await agent.run({ message: 'run' });
  expect(calls).toEqual([undefined, undefined]);
  expect(rows).toEqual([]);
  expect(agent.getLastSnapshot()?.sharedState).not.toHaveProperty('runbookInvocations');
});

it.each(['child', 'run'])('retires progress on the %s signal', async (door) => {
  const controller = new AbortController();
  const leaf = defineTool({
    name: 'source',
    description: 'read',
    execute(_args, ctx) {
      ctx.progress({ phase: 1 });
      controller.abort();
      ctx.progress({ phase: 2 });
      return 'closed';
    },
  });
  const book = product(
    (tools) =>
      flowChart(
        'read',
        async () => {
          await tools.call(
            'source',
            {},
            door === 'child' ? { signal: controller.signal } : undefined,
          );
        },
        'read',
      ).build(),
    { forwardInnerToolEvents: true },
  );
  const { agent } = runWith(book, leaf);
  const rows = rowsFor(agent);
  const running = agent.run(
    { message: 'run' },
    door === 'run' ? { signal: controller.signal } : {},
  );
  if (door === 'run') {
    await expect(running).rejects.toThrow();
    expect(rows.map((row) => row.type)).toEqual([start, progress]);
  } else {
    await expect(running).resolves.toBe('complete');
    expect(rows.map((row) => row.type)).toEqual([start, progress, end]);
  }
  expect(rows[1]?.payload.payload).toEqual({ phase: 1 });
});
