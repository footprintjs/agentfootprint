/**
 * Streamed argument integrity through the public provider factories.
 * The SDK seam supplies decoded events plus an explicitly scripted repaired
 * finalMessage: it is not a substitute implementation of the SDK parser.
 * Browser/gateway controls use byte-chunked fetch responses. No network/keys.
 */
import { expect, vi } from 'vitest';
import { anthropic } from '../../../src/adapters/llm/AnthropicProvider.js';
import { browserAnthropic } from '../../../src/adapters/llm/BrowserAnthropicProvider.js';
import { invokeModelGateway } from '../../../src/adapters/llm/InvokeModelGatewayProvider.js';
import type {
  LLMChunk,
  LLMProvider,
  LLMRequest,
  LLMResponse,
} from '../../../src/provider-contract/types.js';

const MODEL = 'claude-haiku-4-5-20251001';
export const request: LLMRequest = {
  model: MODEL,
  messages: [{ role: 'user', content: 'Use the optional-argument lookup tool.' }],
  tools: [{ name: 'lookup', description: 'Read a local record.', inputSchema: { type: 'object' } }],
};
type Block =
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string; signature: string };
interface Message {
  id: string;
  model: string;
  role: 'assistant';
  content: Block[];
  stop_reason: string;
  usage: { input_tokens: number; output_tokens: number };
}
interface Event {
  type: string;
  index?: number;
  message?: Message;
  content_block?: Block;
  delta?: { type: string; text?: string; partial_json?: string; stop_reason?: string };
  usage?: { output_tokens: number };
}
export interface Fixture {
  events: Event[];
  final: Message;
  abort?: Error;
}

export const startTool = (index: number, id = 'same-id', name = 'lookup'): Event => ({
  type: 'content_block_start',
  index,
  content_block: { type: 'tool_use', id, name, input: {} },
});
export const fragment = (index: number, partial_json: string): Event => ({
  type: 'content_block_delta',
  index,
  delta: { type: 'input_json_delta', partial_json },
});
export const stopTool = (index: number): Event => ({ type: 'content_block_stop', index });
export const terminal = (reason = 'tool_use'): Event[] => [
  {
    type: 'message_delta',
    delta: { type: 'message_delta', stop_reason: reason },
    usage: { output_tokens: 7 },
  },
  { type: 'message_stop' },
];
export function fixture({
  parts = ['{}'],
  input = {},
  closed = true,
  stopped = true,
  reason = 'tool_use',
  thinking = false,
}: {
  parts?: string[];
  input?: Record<string, unknown>;
  closed?: boolean;
  stopped?: boolean;
  reason?: string;
  thinking?: boolean;
} = {}): Fixture {
  const prefix: Block[] = thinking
    ? [{ type: 'thinking', thinking: 'Signed local fixture.', signature: 'signature-unchanged' }]
    : [];
  const index = prefix.length;
  const final: Message = {
    id: 'message-fixture',
    model: MODEL,
    role: 'assistant',
    content: [...prefix, { type: 'tool_use', id: 'same-id', name: 'lookup', input }],
    stop_reason: reason,
    usage: { input_tokens: 11, output_tokens: 7 },
  };
  return {
    final,
    events: [
      {
        type: 'message_start',
        message: {
          ...final,
          content: [],
          stop_reason: '',
          usage: { input_tokens: 11, output_tokens: 1 },
        },
      },
      ...prefix.flatMap((content_block, i) => [
        { type: 'content_block_start', index: i, content_block },
        stopTool(i),
      ]),
      startTool(index),
      ...parts.map((part) => fragment(index, part)),
      ...(closed ? [stopTool(index)] : []),
      ...(stopped ? terminal(reason) : []),
    ],
  };
}

export function wireResponse(value: Fixture, bare = false): Response {
  const text = value.events
    .map((event) => `${bare ? '' : `event: ${event.type}\n`}data: ${JSON.stringify(event)}\n\n`)
    .join('');
  const bytes = new TextEncoder().encode(text);
  let offset = 0;
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset < bytes.length) {
          const end = Math.min(offset + 7, bytes.length);
          controller.enqueue(bytes.slice(offset, end));
          offset = end;
        } else if (value.abort) controller.error(value.abort);
        else controller.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

export function providerFor(mode: 'sdk' | 'browser', value: Fixture) {
  if (mode === 'sdk') {
    const client = {
      messages: {
        create: vi.fn(async () => structuredClone(value.final)),
        stream: vi.fn(() => ({
          async *[Symbol.asyncIterator]() {
            for (const event of value.events) yield structuredClone(event);
            if (value.abort) throw value.abort;
          },
          finalMessage: vi.fn(async () => structuredClone(value.final)),
        })),
      },
    };
    return { provider: anthropic({ _client: client }), sent: client.messages.stream };
  }
  const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { stream?: boolean };
    return body.stream
      ? wireResponse(value)
      : new Response(JSON.stringify(value.final), {
          headers: { 'content-type': 'application/json' },
        });
  });
  return {
    provider: browserAnthropic({ apiKey: 'offline-placeholder', _fetch: fetch }),
    sent: fetch,
  };
}

export async function drain(
  provider: LLMProvider,
  req = request,
  chunks: LLMChunk[] = [],
): Promise<LLMResponse> {
  for await (const chunk of provider.stream!(req)) chunks.push(chunk);
  const terminalChunks = chunks.filter((chunk) => chunk.done);
  expect(terminalChunks).toHaveLength(1);
  const response = terminalChunks[0]?.response;
  expect(response).toBeDefined();
  return response!;
}

export function gateway(value: Fixture) {
  const fetch = vi.fn(async () => wireResponse(value, true));
  return {
    provider: invokeModelGateway({
      baseUrl: 'https://gateway.example.test/bedrock',
      apiKeyHeader: 'api-key',
      apiKey: 'offline-placeholder',
      fetch,
    }),
    sent: fetch,
  };
}
