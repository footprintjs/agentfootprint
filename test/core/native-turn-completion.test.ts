/** Real Messages adapters on a scripted SDK and byte-chunked browser transport. */
import { describe, expect, it, vi } from 'vitest';
import { Agent, defineTool, OutputSchemaError } from '../../src/index.js';
import { anthropic } from '../../src/adapters/llm/AnthropicProvider.js';
import { browserAnthropic } from '../../src/adapters/llm/BrowserAnthropicProvider.js';
import type { LLMProvider } from '../../src/provider-contract/types.js';
import {
  fixture,
  drain,
  terminal,
  wireResponse,
  type Fixture,
} from '../adapters/unit/anthropicStreamFixture.js';

const model = 'claude-haiku-4-5-20251001';
const text = '{"count":0}';
const jsonSchema = {
  type: 'object',
  properties: { count: { type: 'integer' } },
  required: ['count'],
  additionalProperties: false,
};
function answer(reason = 'end_turn'): Fixture {
  const turn = fixture({ reason });
  return {
    final: { ...turn.final, content: [{ type: 'text', text }] },
    events: [
      turn.events[0],
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
      { type: 'content_block_stop', index: 0 },
      ...terminal(reason),
    ],
  };
}

type Path = 'sdk.stream' | 'sdk.complete' | 'browser.stream' | 'browser.complete' | 'custom';
type Scripted = Fixture & { finalFailure?: Error };
function setup(path: Path, first: Scripted, retry = false, streamResponse = wireResponse) {
  const sent = vi.fn().mockReturnValueOnce(first).mockReturnValue(answer()) as () => Scripted;
  const messages = {
    create: async () => sent().final,
    stream: () => {
      const response = sent();
      return {
        async *[Symbol.asyncIterator]() {
          yield* response.events;
          if (response.abort) throw response.abort;
        },
        finalMessage: async () => {
          if (response.finalFailure) throw response.finalFailure;
          return response.final;
        },
      };
    },
  };
  const source: LLMProvider =
    path === 'custom'
      ? {
          name: 'native',
          carriesNativeOutputSchema: true,
          supportsNativeOutputSchema: () => true,
          async complete() {
            const { content, stop_reason } = sent().final;
            return {
              content: text,
              toolCalls: content.flatMap((block) =>
                block.type === 'tool_use'
                  ? [{ name: block.name, args: block.input, id: block.id }]
                  : [],
              ),
              stopReason: stop_reason === 'end_turn' ? 'stop' : stop_reason,
              usage: { input: 1, output: 1 },
            };
          },
        }
      : path.startsWith('sdk')
      ? anthropic({ _client: { messages } })
      : browserAnthropic({
          apiKey: 'offline-placeholder',
          _fetch: async (_, init) => {
            const body = JSON.parse(String(init?.body));
            expect(body.output_config.format.type).toBe('json_schema');
            return body.stream ? streamResponse(sent()) : Response.json(sent().final);
          },
        });
  const { stream, ...complete } = source;
  const provider = path.endsWith('stream') ? { ...complete, stream } : complete;
  const execute = vi.fn(() => 'zero');
  const parse = vi.fn((value: unknown) => value);
  const builder = Agent.create({ provider, model })
    .tool(
      defineTool({
        name: 'lookup',
        description: 'Count observations',
        inputSchema: { type: 'object', properties: {} },
        execute,
      }),
    )
    .outputSchema({ parse }, { strategy: 'native', jsonSchema, retries: 0 });
  if (retry) {
    builder.reliability({
      postDecide: [
        { when: (c) => c.error !== undefined && c.attempt < 2, then: 'retry', kind: 'retry-once' },
      ],
    });
  }
  return { run: builder.build(), sent, execute, parse, provider };
}

describe.each([
  'sdk.stream',
  'sdk.complete',
  'browser.stream',
  'browser.complete',
  'custom',
] as const)('native turn via %s', (path) => {
  it('accepts tools only on a matching tool turn', async () => {
    const { run, sent, execute } = setup(path, fixture({}));
    await expect(run.runTyped('count')).resolves.toEqual({ count: 0 });
    expect(sent).toHaveBeenCalledTimes(2);
    expect(execute).toHaveBeenCalledOnce();
  });
  it.each(['refusal', 'max_tokens', 'end_turn'])(
    'rejects a tool attached to %s',
    async (reason) => {
      const { run, sent, execute, parse } = setup(path, fixture({ reason }));
      await expect(run.runTyped('count')).rejects.toThrow();
      expect(sent).toHaveBeenCalledOnce();
      expect(execute).not.toHaveBeenCalled();
      expect(parse).not.toHaveBeenCalled();
    },
  );
  it.each([false, true])(
    'preserves refusal with a retry-on-error policy (tools=%s)',
    async (tools) => {
      const { run, sent, execute, parse } = setup(
        path,
        tools ? fixture({ reason: 'refusal' }) : answer('refusal'),
        true,
      );
      await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
      expect(run.outputContractUnmet()?.stopReason).toBe('refusal');
      expect(sent).toHaveBeenCalledOnce();
      expect(execute).not.toHaveBeenCalled();
      expect(parse).not.toHaveBeenCalled();
    },
  );
});

describe.each(['sdk.stream', 'browser.stream'] as const)('native completion via %s', (path) => {
  it('does not retry a refused tool turn cut off before message_stop', async () => {
    const value = fixture({ reason: 'refusal' });
    value.events.pop();
    const { run, sent, execute, parse } = setup(path, value, true);
    await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
    expect(run.outputContractUnmet()?.stopReason).toBe('refusal');
    expect(sent).toHaveBeenCalledOnce();
    expect(execute).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
  });

  it.each([
    'no start',
    'raw normalized stop',
    'no terminal',
    'no reason',
    'no message_stop',
    'open block',
    'two reasons',
    'late content',
  ])('rejects parseable JSON with %s', async (damage) => {
    const value = answer();
    const events = value.events;
    if (damage === 'no start') events.shift();
    if (damage === 'raw normalized stop') events.splice(-2, 2, ...terminal('stop'));
    if (damage === 'no terminal') events.splice(-2);
    if (damage === 'no reason') events.splice(-2, 1);
    if (damage === 'no message_stop') events.pop();
    if (damage === 'open block') events.splice(-3, 1);
    if (damage === 'two reasons') events.splice(-2, 0, terminal('max_tokens')[0]);
    if (damage === 'late content') events.push(...events.slice(1, 4));
    const { run, sent, parse } = setup(path, value);
    await expect(run.runTyped('count')).rejects.toThrow();
    expect(sent).toHaveBeenCalledOnce();
    expect(parse).not.toHaveBeenCalled();
  });
});

it('cannot replace an observed SDK refusal with an end_turn in finalMessage', async () => {
  const value = answer();
  value.events = answer('refusal').events;
  const { run, sent, parse } = setup('sdk.stream', value, true);
  await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
  expect(run.outputContractUnmet()?.stopReason).toBe('refusal');
  expect(sent).toHaveBeenCalledOnce();
  expect(parse).not.toHaveBeenCalled();
});

function disconnected(before = false): Scripted {
  const first = fixture({ reason: 'refusal' });
  first.events.splice(before ? -2 : -1);
  first.abort = new Error('Disconnected');
  return first;
}

describe.each(['sdk.stream', 'browser.stream'] as const)('transport errors via %s', (path) => {
  const native = {
    model,
    messages: [{ role: 'user' as const, content: 'count' }],
    outputFormat: { type: 'json_schema' as const, schema: jsonSchema },
  };
  it('keeps only observed counters and never attests final usage after a disconnect', async () => {
    const { provider } = setup(path, disconnected());
    const response = await drain(provider, native);
    expect(response).toMatchObject({ content: '', toolCalls: [], stopReason: 'refusal' });
    expect(response.usage).toEqual({ input: 11, output: 7 });
    expect(response.replay).toBeUndefined();
  });
  it('honours an explicit cancellation after refusal', async () => {
    const cancellation = new AbortController();
    const reason = new Error('Host cancelled');
    const first = Object.defineProperty(disconnected(), 'abort', {
      get() {
        cancellation.abort(reason);
        return new Error('Disconnected');
      },
    });
    const { provider } = setup(path, first);
    await expect(drain(provider, { ...native, signal: cancellation.signal })).rejects.toBe(reason);
  });
  it('preserves a refusal across a thrown disconnect', async () => {
    const { run, sent, execute, parse } = setup(path, disconnected(), true);
    await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
    expect(run.outputContractUnmet()?.stopReason).toBe('refusal');
    expect(sent).toHaveBeenCalledOnce();
    expect(execute).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
  });
  it('allows the configured retry before a refusal', async () => {
    const { run, sent, execute } = setup(path, disconnected(true), true);
    await expect(run.runTyped('count')).resolves.toEqual({ count: 0 });
    expect(sent).toHaveBeenCalledTimes(2);
    expect(execute).not.toHaveBeenCalled();
  });
  it('never invents a missing counter after a refusal', async () => {
    const first = disconnected();
    delete first.events.at(-1)?.usage;
    const { run, sent, execute, parse } = setup(path, first, true);
    await expect(run.runTyped('count')).rejects.toThrow(/refusal/i);
    expect(sent).toHaveBeenCalledOnce();
    expect(execute).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
  });
});

it('retains the SDK refusal if finalMessage throws', async () => {
  const first = { ...fixture({ reason: 'refusal' }), finalFailure: new Error('No final') };
  const { run, sent, execute, parse } = setup('sdk.stream', first, true);
  await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
  expect(run.outputContractUnmet()?.stopReason).toBe('refusal');
  expect(sent).toHaveBeenCalledOnce();
  expect(execute).not.toHaveBeenCalled();
  expect(parse).not.toHaveBeenCalled();
});

describe.each(['sdk.stream', 'sdk.complete', 'browser.complete'] as const)(
  'malformed refusal via %s',
  (path) => {
    it.each([null, undefined, [null], {}])('never reads refused content %j', async (content) => {
      const first = fixture({ reason: 'refusal' });
      Object.assign(first.final, { content });
      const { run, sent, execute, parse } = setup(path, first, true);
      await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
      expect(run.outputContractUnmet()?.stopReason).toBe('refusal');
      expect(sent).toHaveBeenCalledOnce();
      expect(execute).not.toHaveBeenCalled();
      expect(parse).not.toHaveBeenCalled();
    });
    it('never retries after refusal with absent final counters', async () => {
      const first = fixture({ reason: 'refusal' });
      Object.assign(first.final, { content: null, usage: null });
      const { run, sent, execute, parse } = setup(path, first, true);
      await expect(run.runTyped('count')).rejects.toThrow(/refusal/i);
      expect(sent).toHaveBeenCalledOnce();
      expect(execute).not.toHaveBeenCalled();
      expect(parse).not.toHaveBeenCalled();
    });
  },
);

it('a missing SDK final cannot undo a refusal observed on the stream', async () => {
  const first = fixture({ reason: 'refusal' });
  Object.assign(first, { final: null });
  const { run, sent, execute, parse } = setup('sdk.stream', first, true);
  await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
  expect(run.outputContractUnmet()?.stopReason).toBe('refusal');
  expect(sent).toHaveBeenCalledOnce();
  expect(execute).not.toHaveBeenCalled();
  expect(parse).not.toHaveBeenCalled();
});

describe('browser event-stream framing', () => {
  for (const [label, newline, bare] of [
    ['split CRLF', '\r\n', false],
    ['CR', '\r', false],
    ['LF with a comment', '\n', false],
    ['data without a named event', '\n', true],
  ] as const) {
    const framed = (value: Fixture): Response => {
      const wire = [
        ': keep-alive',
        ...value.events.map(
          (event) =>
            (bare ? '' : 'event: ' + event.type + newline) + 'data: ' + JSON.stringify(event),
        ),
        '',
      ].join(newline + newline);
      const bytes = new TextEncoder().encode(wire);
      return new Response(
        new ReadableStream({
          start(controller) {
            // Split every CRLF pair across reads.
            for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
            controller.close();
          },
        }),
      );
    };

    it('accepts an intact answer with ' + label, async () => {
      const { run, sent } = setup('browser.stream', answer(), false, framed);
      await expect(run.runTyped('count')).resolves.toEqual({ count: 0 });
      expect(sent).toHaveBeenCalledOnce();
    });

    it('keeps refusal terminal with ' + label, async () => {
      const refused = answer('refusal');
      refused.events.splice(2, 1);
      const { run, sent, execute, parse } = setup('browser.stream', refused, true, framed);
      await expect(run.runTyped('count')).rejects.toBeInstanceOf(OutputSchemaError);
      expect(run.outputContractUnmet()?.stopReason).toBe('refusal');
      expect(sent).toHaveBeenCalledOnce();
      expect(execute).not.toHaveBeenCalled();
      expect(parse).not.toHaveBeenCalled();
    });
  }
});

it.each(['sdk.stream', 'browser.stream', 'sdk.complete', 'browser.complete'] as const)(
  'rejects non-string text before coercion on %s',
  async (path) => {
    const value = answer();
    Object.assign(value.final.content[0], { text: [text] });
    value.events.splice(2, 1);
    Object.assign(value.events[1].content_block ?? {}, { text: [text] });
    const { run, parse, execute } = setup(path, value);
    await expect(run.runTyped('count')).rejects.toThrow();
    expect(parse).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  },
);

it.each(['sdk.stream', 'browser.stream'] as const)(
  'does not discard malformed text deltas on %s',
  async (path) => {
    const value = answer();
    value.events.splice(2, 0, {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: [] as unknown as string },
    });
    const { run, parse } = setup(path, value);
    await expect(run.runTyped('count')).rejects.toThrow();
    expect(parse).not.toHaveBeenCalled();
  },
);
