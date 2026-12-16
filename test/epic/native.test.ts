import { it, expect } from 'vitest';
import { Agent, defineTool } from '../../src/index.js';
import { decide, flowChart, FlowChartExecutor } from 'footprintjs';
import { recordRun, decisionRecorder } from '../../src/observe.js';
import { invokeModelGateway, mock } from '../../src/doors/providers.js';
import { withRetry } from '../../src/doors/resilience.js';

const model = 'us.anthropic.claude-haiku-4-5-20251001-v1:0';
const reply = () =>
  Response.json({
    role: 'assistant',
    type: 'message',
    content: [{ type: 'text', text: 'yes' }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 3, output_tokens: 1 },
  });
async function run(enabled: boolean, limit = 32) {
  const bodies: string[] = [];
  const port = invokeModelGateway({
    baseUrl: 'https://fixture.invalid',
    apiKeyHeader: 'x-test',
    apiKey: 'synthetic',
    fetch: async (_input, init) => {
      bodies.push(String(init?.body));
      return bodies.length === 1 ? new Response('private diagnostic', { status: 503 }) : reply();
    },
  });
  const trace = decisionRecorder(limit);
  const provider = withRetry(
    { name: port.name, complete: port.complete.bind(port) },
    { maxAttempts: 2, initialDelayMs: 1 },
  );
  const agent = Agent.create({ provider, model, recordGatewayAttempts: enabled })
    .watch(trace)
    .build();
  const recording = recordRun(agent);
  const answer = await agent.run({ message: 'private prompt' });
  const frozen = JSON.parse(JSON.stringify(recording.toRecording()));
  const row = frozen.snapshot.recorders.find(
    (item: { name: string }) => item.name === 'NativeDecisions',
  );
  expect(row.data).toEqual(trace.read());
  recording.stop();
  return { bodies, answer, trace: trace.read() };
}
it('records each actual gateway POST once on the call stage with no wire differences', async () => {
  const normal = await run(false);
  const armed = await run(true);
  expect(armed.answer).toBe('yes');
  expect(armed.bodies).toEqual(normal.bodies);
  expect(armed.bodies).toHaveLength(2);
  expect(normal.trace.rows.some((r) => r.kind === 'http')).toBe(false);
  expect(armed.trace.end).toBe('ended');
  const calls = armed.trace.rows.filter((r) => r.kind === 'http');
  expect(calls.map((r) => r.result)).toEqual(['failed', 'ok']);
  expect(new Set(calls.map((r) => r.series)).size).toBe(2);
  expect(armed.trace.rows.map((r) => r.kind)).toEqual(
    expect.arrayContaining(['routing', 'retry', 'branch']),
  );
  expect(JSON.stringify(armed.trace)).not.toContain('private');
  const short = await run(true, 1);
  expect(short.trace.rows).toHaveLength(1);
  expect(short.trace.omitted).toBe(armed.trace.rows.length - 1);
});
it('captures a denied gate without its protected inputs and keeps a fresh leg separate', async () => {
  const trace = decisionRecorder();
  const agent = Agent.create({
    provider: mock({
      replies: [{ toolCalls: [{ id: 'a', name: 'lookup', args: {} }] }, 'none', 'later'],
    }),
    model: 'fixture',
    permissionChecker: {
      name: 'private-policy',
      check: async () => ({ result: 'deny', reason: 'private-policy' }),
    },
  })
    .tool(
      defineTool({
        name: 'lookup',
        description: 'test',
        inputSchema: { type: 'object', properties: {} },
        execute: () => {
          throw new Error('should not execute');
        },
      }),
    )
    .watch(trace)
    .build();
  await agent.run({ message: 'test' });
  const first = trace.read();
  expect(first.rows).toContainEqual(
    expect.objectContaining({
      kind: 'permission',
      result: 'deny',
      input: 'tool_call',
      through: expect.any(Number),
      logRunId: expect.any(String),
      stage: expect.stringContaining('tool-calls'),
    }),
  );
  expect(JSON.stringify(first)).not.toContain('private-policy');
  await agent.run({ message: 'next' });
  expect(trace.read().runId).not.toBe(first.runId);
  expect(trace.read().rows.every((r) => r.kind !== 'permission')).toBe(true);
});

function sse(stall = false) {
  const events = [
    { type: 'message_start', message: { id: 'm', usage: { input_tokens: 1 } } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'yes' } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
    { type: 'message_stop' },
  ];
  const data = new TextEncoder().encode(
    events
      .slice(0, stall ? 2 : 4)
      .map((event) => 'data: ' + JSON.stringify(event) + '\n\n')
      .join(''),
  );
  return new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(data);
        if (!stall) c.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}
it.each([true, false])(
  'records actual timeout, policy retry and success in order (stream %s)',
  async (stream) => {
    const trace = decisionRecorder();
    const bodies: string[] = [];
    const port = invokeModelGateway({
      baseUrl: 'https://fixture.invalid',
      apiKeyHeader: 'x-test',
      apiKey: 'synthetic',
      timeoutMs: 70,
      fetch: async (_url, init) => {
        bodies.push(String(init?.body));
        if (bodies.length === 1) return new Promise<Response>(() => {});
        return stream ? sse() : reply();
      },
    });
    const provider = withRetry(
      stream ? port : { name: port.name, complete: port.complete.bind(port) },
      { maxAttempts: 2, initialDelayMs: 1 },
    );
    const agent = Agent.create({ provider, model, recordGatewayAttempts: true })
      .watch(trace)
      .build();
    expect(await agent.run({ message: 'question' })).toBe('yes');
    const saved = JSON.parse(JSON.stringify(trace.read())) as ReturnType<typeof trace.read>;
    expect(bodies).toEqual([bodies[0], bodies[0]]);
    expect(
      saved.rows.filter((r) => r.kind === 'http' || r.kind === 'retry').map((r) => r.result),
    ).toEqual(['timeout', 'retry', 'ok']);
    const attempt = saved.rows.find((r) => r.kind === 'http')!;
    expect(attempt.series?.startsWith(attempt.stage + '@')).toBe(true);
    expect(attempt.input).toBe(stream ? 'model.gateway.stream.http' : 'model.gateway.invoke.http');
    expect(saved.rows.find((r) => r.kind === 'routing')).toMatchObject({
      input: 'no-calls',
      result: 'final',
    });
  },
);
it('retains an unsuccessful stream ending after a token without sending again', async () => {
  const trace = decisionRecorder();
  let sends = 0;
  const port = invokeModelGateway({
    baseUrl: 'https://fixture.invalid',
    apiKeyHeader: 'x-test',
    apiKey: 'synthetic',
    timeoutMs: 60,
    fetch: async () => {
      sends++;
      return sse(true);
    },
  });
  const agent = Agent.create({
    provider: withRetry(port, { maxAttempts: 2, initialDelayMs: 1 }),
    model,
    recordGatewayAttempts: true,
  })
    .watch(trace)
    .build();
  await expect(agent.run({ message: 'test' })).rejects.toThrow();
  expect(sends).toBe(1);
  expect(
    trace
      .read()
      .rows.filter((r) => r.kind === 'http')
      .map((r) => r.result),
  ).toEqual(['timeout']);
});
it('never counts a refusal before fetching', async () => {
  const trace = decisionRecorder();
  const port = invokeModelGateway({
    baseUrl: 'https://fixture.invalid',
    apiKeyHeader: 'x-test',
    apiKey: () => {
      throw new Error('unavailable');
    },
    fetch: async () => {
      throw new Error('unexpected');
    },
  });
  const agent = Agent.create({ provider: port, model, recordGatewayAttempts: true })
    .watch(trace)
    .build();
  await expect(agent.run({ message: 'test' })).rejects.toThrow();
  expect(trace.read().rows.some((r) => r.kind === 'http')).toBe(false);
});
it('retains checker and branch positions without unsupported values', async () => {
  const trace = decisionRecorder();
  const agent = Agent.create({
    provider: mock({
      replies: [{ toolCalls: [{ id: 'p', name: 'read', args: {} }] }, 'The total was 987654.'],
    }),
    model: 'fixture',
  })
    .tool(
      defineTool({
        name: 'read',
        description: 'test',
        inputSchema: { type: 'object', properties: {} },
        execute: () => 'Total: 333333',
      }),
    )
    .namesAndNumbersFromEvidence({ posture: 'assist' })
    .watch(trace)
    .build();
  await agent.run({ message: 'read total' });
  const record = trace.read();
  expect(record.rows).toContainEqual(
    expect.objectContaining({
      kind: 'checker',
      stage: expect.any(String),
      count: 1,
      result: 'flagged',
      input: 'assist',
    }),
  );
  expect(record.rows.filter((r) => r.kind === 'branch').length).toBeGreaterThanOrEqual(2);
  expect(JSON.stringify(record)).not.toMatch(/987654|333333/);
});
it('keeps caller cancellation separate from a provider timeout', async () => {
  const controller = new AbortController();
  const trace = decisionRecorder();
  let sends = 0;
  const port = invokeModelGateway({
    baseUrl: 'https://fixture.invalid',
    apiKeyHeader: 'x-test',
    apiKey: 'synthetic',
    timeoutMs: 120,
    fetch: async () => {
      sends++;
      queueMicrotask(() => controller.abort());
      return new Promise<Response>(() => {});
    },
  });
  const agent = Agent.create({
    provider: withRetry(port, { maxAttempts: 2, initialDelayMs: 1 }),
    model,
    recordGatewayAttempts: true,
  })
    .watch(trace)
    .build();
  await expect(
    agent.run({ message: 'test' }, { env: { signal: controller.signal } }),
  ).rejects.toThrow();
  expect(sends).toBe(1);
  expect(
    trace
      .read()
      .rows.filter((r) => r.kind === 'http')
      .map((r) => r.result),
  ).toEqual(['aborted']);
  expect(trace.read().rows.some((r) => r.kind === 'retry')).toBe(false);
});

it('keeps rule ordinals and input counts on the native decision without copying application values', async () => {
  const trace = decisionRecorder();
  const chart = flowChart(
    'Start',
    (s) => {
      s.total = 23235;
    },
    'start',
  )
    .addDeciderFunction(
      'Which',
      (s) => decide(s, [{ when: { total: { gt: 100 } }, then: 'over', label: 'private' }], 'under'),
      'route',
    )
    .addFunctionBranch('over', 'Above', () => {}, 'over')
    .addFunctionBranch('under', 'Below', () => {}, 'under')
    .end()
    .build();
  const executor = new FlowChartExecutor(chart);
  executor.attachFlowRecorder(trace);
  await executor.run();
  const saved = trace.read();
  expect(saved.rows).toContainEqual(
    expect.objectContaining({
      kind: 'branch',
      result: 'matched',
      stage: expect.stringContaining('route#'),
      input: 'filter',
      inputs: 1,
      ordinal: 0,
    }),
  );
  expect(JSON.stringify(saved)).not.toMatch(/23235|private/);
});
it('refuses crossed runs and endings after the seal without repairing the missing coverage', async () => {
  expect(() => decisionRecorder(0)).toThrow();
  expect(() => decisionRecorder(1025)).toThrow();
  const trace = decisionRecorder();
  function boundary(id: string) {
    return { traversalContext: { runId: id } } as Parameters<
      NonNullable<typeof trace.onRunStart>
    >[0];
  }
  trace.onRunStart?.(boundary('a'));
  trace.onRunEnd?.(boundary('b'));
  trace.onRunEnd?.(boundary('a'));
  expect(trace.read().end).toBe('incomplete');
  trace.clear?.();
  trace.onRunStart?.(boundary('b'));
  trace.onRunEnd?.(boundary('b'));
  trace.onRunEnd?.(boundary('b'));
  expect(trace.read().end).toBe('incomplete');
});

it('does not report failed URL preparation as a gateway send', async () => {
  const trace = decisionRecorder();
  let sends = 0;
  const gateway = invokeModelGateway({
    baseUrl: 'https://fixture.invalid',
    apiKeyHeader: 'x-test',
    apiKey: 'synthetic',
    fetch: async () => {
      sends++;
      return reply();
    },
  });
  const agent = Agent.create({
    provider: withRetry(gateway, { maxAttempts: 2, initialDelayMs: 1 }),
    model: model + String.fromCharCode(0xd800),
    recordGatewayAttempts: true,
  })
    .watch(trace)
    .build();
  await expect(agent.run({ message: 'test' })).rejects.toThrow();
  expect(sends).toBe(0);
  expect(trace.read().rows.filter((r) => r.kind === 'http')).toHaveLength(0);
});
it('runs both local examples', async () => {
  const { run } = await import('../../examples/features/150-native-decisions.js');
  const result = await run('read status');
  expect(result.decisions.rows.filter((r) => r.kind === 'http').map((r) => r.result)).toEqual([
    'ok',
  ]);
  const approval = await import('../../examples/features/134-durable-nested-approval.js');
  expect(await approval.run('Review the refund')).toEqual('Finance review finished.');
});
