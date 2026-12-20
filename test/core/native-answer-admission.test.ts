/** Real Messages adapter and Agent, with only the SDK transport scripted. */
import { describe, expect, it, vi } from 'vitest';
import { Agent, allow, defineTool, OutputSchemaError } from '../../src/index.js';
import { defineSkill } from '../../src/injection-engine.js';
import { anthropic } from '../../src/adapters/llm/AnthropicProvider.js';
import { fixture, terminal, type Fixture } from '../adapters/unit/anthropicStreamFixture.js';

const model = 'claude-haiku-4-5-20251001';
const jsonSchema = {
  type: 'object',
  properties: { count: { type: 'integer' } },
  required: ['count'],
  additionalProperties: false,
};
const valid = '{"count":0}';
const format = { type: 'json_schema', schema: jsonSchema };
const options = { strategy: 'native', jsonSchema } as const;

function reply(text = valid, stop = 'end_turn'): Fixture {
  const turn = fixture({ reason: stop });
  return {
    final: {
      ...turn.final,
      content: [{ type: 'text', text }],
      stop_reason: stop,
      usage: { input_tokens: 2, output_tokens: 3 },
    },
    events: [
      turn.events[0],
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
      { type: 'content_block_stop', index: 0 },
      ...terminal(stop),
    ],
  };
}

/** A fully formed tool request whose text alone would satisfy the schema. */
function toolTurn(content = '{"count":1}'): Fixture {
  const call = fixture({});
  const text = reply(content);
  return {
    final: { ...call.final, content: [...text.final.content, ...call.final.content] },
    events: [
      call.events[0],
      ...text.events.slice(1, 4),
      ...call.events
        .slice(1)
        .map((event) => (event.index === undefined ? event : { ...event, index: event.index + 1 })),
    ],
  };
}

function setup(transport: 'stream' | 'complete', ...responses: Fixture[]) {
  const sent: Record<string, unknown>[] = [];
  function send(params: Record<string, unknown>) {
    const next = responses[sent.length];
    if (!next) throw new Error('Unexpected extra request');
    sent.push(params);
    return next;
  }
  const messages = {
    create: vi.fn(async (params: Record<string, unknown>) => send(params).final),
    stream: vi.fn((params: Record<string, unknown>) => {
      const next = send(params);
      return {
        async *[Symbol.asyncIterator]() {
          yield* next.events;
        },
        finalMessage: async () => next.final,
      };
    }),
  };
  const { stream, ...completion } = anthropic({ _client: { messages } as never });
  const provider = transport === 'stream' ? { ...completion, stream } : completion;
  const parse = vi.fn((value: unknown) => value);
  const agent = Agent.create({ provider, model }).outputSchema({ parse }, options);
  return { sent, agent, parse, messages, provider };
}

describe.each(['stream', 'complete'] as const)('native Messages via %s', (transport) => {
  it('sends a closed schema with no tools', async () => {
    const { sent, agent, messages } = setup(transport, reply());
    await expect(agent.build().runTyped('count')).resolves.toEqual({ count: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0].output_config).toEqual({ format });
    expect(sent[0].tools).toBeUndefined();
    expect(messages[transport === 'stream' ? 'stream' : 'create']).toHaveBeenCalledOnce();
  });

  it('admits an intermediate tool turn without treating it as a JSON answer', async () => {
    const { sent, agent } = setup(transport, toolTurn(), reply());
    const execute = vi.fn(() => 'zero');
    const lookup = defineTool({
      name: 'lookup',
      description: 'Count observations',
      inputSchema: { type: 'object', properties: {} },
      execute,
    });
    await expect(agent.tool(lookup).build().runTyped('count')).resolves.toEqual({ count: 0 });
    expect(execute).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(2);
    for (const params of sent) {
      expect(params.output_config).toEqual({ format });
      expect(params.tools).toMatchObject([{ name: 'lookup' }]);
      expect(params.tool_choice).toBeUndefined();
    }
  });

  it.each([false, true])(
    'withholds the text of an undispatched tool turn at the iteration cap (wrap-up=%s)',
    async (wrapUpAtMaxIterations) => {
      const { provider, parse, sent } = setup(transport, toolTurn(), toolTurn());
      const execute = vi.fn(() => 'zero');
      const run = Agent.create({ provider, model, maxIterations: 1, wrapUpAtMaxIterations })
        .tool(
          defineTool({
            name: 'lookup',
            description: 'Count observations',
            inputSchema: { type: 'object', properties: {} },
            execute,
          }),
        )
        .outputSchema({ parse }, options)
        .build();
      await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
      expect(run.outputContractUnmet()?.error).toContain('tool_use');
      expect(sent).toHaveLength(wrapUpAtMaxIterations ? 2 : 1);
      expect(parse).not.toHaveBeenCalled();
      expect(execute).not.toHaveBeenCalled();
    },
  );

  it.each(['tool request', 'terminal JSON', 'cost halt'])(
    'spends no schema retry after a budget stop (%s)',
    async (kind) => {
      const first = kind === 'tool request' ? toolTurn('{') : reply('{');
      const { provider, parse, sent } = setup(transport, first, reply());
      const run = Agent.create({
        provider,
        model,
        maxIterations: kind === 'cost halt' ? 8 : 1,
        wrapUpAtMaxIterations: false,
        pricingTable: { name: 'test', pricePerToken: () => 1 },
        ...(kind === 'cost halt' && { costBudget: { usd: 0.01, onExceed: 'halt' as const } }),
      })
        .outputSchema({ parse }, { ...options, retries: 1 })
        .build();
      await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
      expect(sent).toHaveLength(1);
      expect(run.outputContractUnmet()?.retriesSpent).toBe(0);
      expect(parse).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['multiple objects', valid + valid],
    ['fenced answer', '```json\n' + valid + '\n```'],
    ['repeated name', '{"count":3,"count":0}'],
    ['escaped alias', '{"count":3,"c\\u006funt":0}'],
    ['nested alias', '{"item":{"k":2,"k":3}}'],
    ['rounded number', '{"count":9007199254740993}'],
    ['overflow', '{"count":1e500}'],
  ])('rejects %s before an application parser sees a value', async (_, text) => {
    const { agent, parse } = setup(transport, reply(text));
    const run = agent.build();
    await expect(run.runTyped('count')).rejects.toMatchObject({
      name: 'OutputSchemaError',
      stage: 'json-parse',
    });
    expect(run.outputContractUnmet()?.stage).toBe('json-parse');
    expect(parse).not.toHaveBeenCalled();
  });

  it.each(['max_tokens', 'model_context_window_exceeded', 'refusal'])(
    'rejects even parseable text on a %s stop with reliability enabled',
    async (reason) => {
      const { agent, parse } = setup(transport, reply(valid, reason));
      const run = agent.reliability({ postDecide: [] }).build();
      await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
      expect(run.outputContractUnmet()?.stopReason).toBe(reason);
      expect(parse).not.toHaveBeenCalled();
    },
  );

  it.each(['pause_turn', 'tool_use', 'stop_sequence'])(
    'rejects a terminal answer without a completed turn (%s)',
    async (reason) => {
      const { agent, parse } = setup(transport, reply(valid, reason));
      await expect(agent.build().runTyped('count')).rejects.toThrow();
      expect(parse).not.toHaveBeenCalled();
    },
  );

  it('never dispatches a tool attached to a refusal', async () => {
    const { agent } = setup(transport, fixture({ reason: 'refusal' }));
    const execute = vi.fn(() => 'zero');
    const lookup = defineTool({
      name: 'lookup',
      description: 'Count observations',
      inputSchema: { type: 'object', properties: {} },
      execute,
    });
    await expect(agent.tool(lookup).build().runTyped('count')).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
  });

  it('does not retry a native refusal carrying invalid findings references', async () => {
    const text = JSON.stringify({
      count: 1,
      _findings: { previous: [{ toolCallId: 'not-served', standing: 'fact' }] },
    });
    const { provider, parse, sent } = setup(transport, reply(text, 'refusal'), reply());
    const run = Agent.create({ provider, model })
      .outputSchema({ parse }, { ...options, retries: 1 })
      .findings()
      .build();
    await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
    expect(sent).toHaveLength(1);
    expect(parse).not.toHaveBeenCalled();
    expect(run.outputContractUnmet()?.stopReason).toBe('refusal');
  });
});

const duplicate = '{"count":3,"count":0}';

it('keeps the failed attempt but judges the later answer after a skill step nudge', async () => {
  const call = (name: string, id: string, input: Record<string, unknown> = {}): Fixture => {
    const turn = reply('', 'tool_use');
    return {
      ...turn,
      final: { ...turn.final, id, content: [{ type: 'tool_use', name, id, input }] },
    };
  };
  const { agent } = setup(
    'complete',
    call('read_skill', 't1', { id: 'refund' }),
    call('lookup', 't2'),
    reply(duplicate),
    call('export', 't3'),
    reply(),
  );
  const tool = (name: string) =>
    defineTool({
      name,
      description: name,
      inputSchema: { type: 'object', properties: {} },
      execute: () => 'done',
    });
  const skill = defineSkill({
    id: 'refund',
    description: 'refund',
    body: 'refund',
    tools: [tool('lookup'), tool('export')],
    steps: [
      { tool: 'lookup', note: 'count' },
      { tool: 'export', note: 'write count' },
    ],
  });
  const run = agent.injection(skill).build();
  await expect(run.runTyped('refund')).resolves.toEqual({ count: 0 });
  expect(run.getSnapshot()?.sharedState?.outputAttempts).toMatchObject([
    { outcome: 'exhausted', stage: 'json-parse' },
    { outcome: 'passed' },
  ]);
  expect(run.outputContractUnmet()).toBeUndefined();
});

it.each([undefined, 'end_turn', 'pause_turn', 'stop_sequence', 'tool_use'])(
  'requires a normalized completed native stop even on a custom provider (%s)',
  async (stopReason) => {
    const { provider, parse } = setup('complete');
    const incomplete = {
      ...provider,
      complete: async () => ({
        content: valid,
        toolCalls: [],
        usage: { input: 1, output: 1 },
        stopReason: stopReason as string,
      }),
    };
    const run = Agent.create({ provider: incomplete, model })
      .outputSchema({ parse }, options)
      .build();
    await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
    expect(parse).not.toHaveBeenCalled();
  },
);

it('cannot reverse a failed native schema check by invoking a stateful parser again', async () => {
  const { agent, parse } = setup('complete', reply());
  parse.mockImplementationOnce(() => {
    throw new Error('The application rejected this candidate.');
  });
  const run = agent.build();
  await expect(run.runTyped('count')).rejects.toMatchObject({
    name: 'OutputSchemaError',
    stage: 'schema-validate',
  });
  expect(parse).toHaveBeenCalledOnce();
});

it('judges the SDK final message even if a streamed preview looked correct', async () => {
  const { agent, parse } = setup('stream', { ...reply(duplicate), events: reply().events });
  await expect(agent.build().runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
  expect(parse).not.toHaveBeenCalled();
});

it('uses only the corrected answer after a bounded re-ask under automatic native selection', async () => {
  const { provider, parse, sent } = setup('complete', reply(duplicate), reply('{"count":7}'));
  const run = Agent.create({ provider, model })
    .outputSchema({ parse }, { jsonSchema, retries: 1 })
    .build();
  await expect(run.runTyped('count')).resolves.toEqual({ count: 7 });
  expect(sent).toHaveLength(2);
  expect(parse).not.toHaveBeenCalledWith({ count: 0 });
  expect(run.outputContractUnmet()).toBeUndefined();
});

it('retains explicit instruction fallback semantics for a whole-answer fence', async () => {
  const { provider, parse, sent } = setup('complete', reply('```json\n' + valid + '\n```'));
  const run = Agent.create({ provider, model })
    .outputSchema({ parse }, { jsonSchema, strategy: 'instruct' })
    .build();
  await expect(run.runTyped('count')).resolves.toEqual({ count: 0 });
  expect(sent[0].output_config).toBeUndefined();
});

it('cannot certify duplicate fields through an observing validator', async () => {
  const { agent, parse } = setup('complete', reply(duplicate));
  const validate = vi.fn(() => ({
    checks: [{ id: 'test', disposition: 'checked-pass' as const }],
  }));
  const run = agent
    .answerValidation({ id: 'test', version: '1', mode: 'observe', validate })
    .build();
  await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
  expect(parse).not.toHaveBeenCalled();
  expect(validate).not.toHaveBeenCalled();
  expect(run.answerValidation()?.schemaAccepted).toBe(false);
});

it('attributes an ambiguous rewrite to the responsible output middleware', async () => {
  const { agent } = setup('complete', reply());
  const run = agent
    .messageMiddleware({
      name: 'rewrite',
      onMessage: (msg) => (msg.phase === 'output' ? allow(duplicate, 'rewrite') : allow()),
    })
    .build();
  await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
  expect(run.outputContractUnmet()?.brokenBy).toBe('rewrite');
});

it('does not let a rewritten value erase a malformed native answer', async () => {
  const { agent, parse } = setup('complete', reply(duplicate));
  const run = agent
    .messageMiddleware({
      name: 'rewrite',
      onMessage: (msg) => (msg.phase === 'output' ? allow(valid, 'rewrite') : allow()),
    })
    .build();
  await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
  expect(parse).not.toHaveBeenCalled();
  expect(run.outputContractUnmet()?.brokenBy).toBeUndefined();
});

it('can use an explicit reliability rule after invalid JSON without passing it to the parser', async () => {
  const { agent, parse } = setup('complete', reply(duplicate));
  const run = agent
    .reliability({
      postDecide: [
        { when: (s) => s.errorKind === 'schema-fail', then: 'fallback', kind: 'local-answer' },
      ],
      fallback: async () => ({
        content: '{"count":8}',
        toolCalls: [],
        usage: { input: 0, output: 0 },
        stopReason: 'stop',
      }),
    })
    .build();
  await expect(run.runTyped('count')).resolves.toEqual({ count: 8 });
  expect(parse).not.toHaveBeenCalledWith({ count: 0 });
});
