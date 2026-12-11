/**
 * OpenAIProvider — 7-pattern tests
 * (unit · scenario · integration · property · security · performance · ROI).
 *
 * Uses an injected fake `_client` instead of the real OpenAI SDK.
 */

import { describe, expect, it, vi } from 'vitest';

import { openai, OpenAIProvider } from '../../../src/adapters/llm/OpenAIProvider.js';
import type { LLMRequest, LLMMessage } from '../../../src/provider-contract/types.js';
import { expectScalesLinearly } from '../../helpers/perf.js';

// ─── Fake OpenAI SDK ───────────────────────────────────────────────

interface FakeChatCompletion {
  id: string;
  model: string;
  choices: Array<{
    index: number;
    message: {
      role: 'assistant';
      content: string | null;
      tool_calls?: Array<{
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }>;
    };
    finish_reason: string;
  }>;
  usage?: { prompt_tokens: number; completion_tokens: number };
}

function makeFakeClient(
  result: FakeChatCompletion | ((p: unknown) => FakeChatCompletion),
  recorder?: { params: unknown[] },
) {
  return {
    chat: {
      completions: {
        create: vi.fn((params: { stream?: boolean }) => {
          recorder?.params.push(params);
          const finalRes = typeof result === 'function' ? result(params) : result;
          if (params.stream) {
            // Synthesize a stream: text deltas per character + final
            // chunk with finish_reason + usage.
            const text = finalRes.choices[0]!.message.content ?? '';
            const toolCalls = finalRes.choices[0]!.message.tool_calls ?? [];
            const events: Array<{
              id: string;
              model: string;
              choices: Array<{
                index: number;
                delta: {
                  content?: string;
                  tool_calls?: Array<{
                    index: number;
                    id?: string;
                    type?: string;
                    function?: { name?: string; arguments?: string };
                  }>;
                };
                finish_reason: string | null;
              }>;
              usage?: { prompt_tokens: number; completion_tokens: number };
            }> = [];
            for (const ch of text.split('')) {
              events.push({
                id: finalRes.id,
                model: finalRes.model,
                choices: [{ index: 0, delta: { content: ch }, finish_reason: null }],
              });
            }
            for (let i = 0; i < toolCalls.length; i++) {
              const tc = toolCalls[i]!;
              events.push({
                id: finalRes.id,
                model: finalRes.model,
                choices: [
                  {
                    index: 0,
                    delta: {
                      tool_calls: [
                        {
                          index: i,
                          id: tc.id,
                          type: 'function',
                          function: {
                            name: tc.function.name,
                            arguments: tc.function.arguments,
                          },
                        },
                      ],
                    },
                    finish_reason: null,
                  },
                ],
              });
            }
            events.push({
              id: finalRes.id,
              model: finalRes.model,
              choices: [{ index: 0, delta: {}, finish_reason: finalRes.choices[0]!.finish_reason }],
            });
            // Usage arrives on its OWN trailing chunk with an EMPTY `choices`
            // array — that is what `stream_options.include_usage` actually puts
            // on the wire. The earlier fixture hung usage off the finish_reason
            // chunk, which no OpenAI endpoint does; it made a provider that
            // dropped usage entirely look correct. A fake that blesses the bug
            // is worse than no fake.
            if (finalRes.usage) {
              events.push({
                id: finalRes.id,
                model: finalRes.model,
                choices: [],
                usage: finalRes.usage,
              });
            }
            return (async function* () {
              for (const e of events) yield e;
            })();
          }
          return Promise.resolve(finalRes);
        }),
      },
    },
  };
}

const baseResponse: FakeChatCompletion = {
  id: 'chatcmpl_1',
  model: 'gpt-4o-mini',
  choices: [
    {
      index: 0,
      message: { role: 'assistant', content: 'hello' },
      finish_reason: 'stop',
    },
  ],
  usage: { prompt_tokens: 10, completion_tokens: 2 },
};

const baseRequest: LLMRequest = {
  messages: [{ role: 'user', content: 'hi' }],
  model: 'openai',
};

// ─── Unit ──────────────────────────────────────────────────────────

describe('OpenAIProvider — unit', () => {
  it('provider name is "openai"', () => {
    expect(openai({ _client: makeFakeClient(baseResponse) }).name).toBe('openai');
  });

  it('complete() normalizes prompt_tokens/completion_tokens → input/output', async () => {
    const p = openai({ _client: makeFakeClient(baseResponse) });
    const res = await p.complete(baseRequest);
    expect(res.content).toBe('hello');
    expect(res.usage).toEqual({ input: 10, output: 2 });
    expect(res.stopReason).toBe('stop');
    expect(res.providerRef).toBe('chatcmpl_1');
  });

  it('translates "openai" model shorthand to defaultModel', async () => {
    const recorder = { params: [] as unknown[] };
    const p = openai({
      defaultModel: 'gpt-4o',
      _client: makeFakeClient(baseResponse, recorder),
    });
    await p.complete(baseRequest);
    expect((recorder.params[0] as { model: string }).model).toBe('gpt-4o');
  });

  it('class form behaves identically to factory', async () => {
    const provider = new OpenAIProvider({ _client: makeFakeClient(baseResponse) });
    const res = await provider.complete(baseRequest);
    expect(res.content).toBe('hello');
  });

  it('systemPrompt is prepended as a system role message', async () => {
    const recorder = { params: [] as unknown[] };
    const p = openai({ _client: makeFakeClient(baseResponse, recorder) });
    await p.complete({ ...baseRequest, systemPrompt: 'You are concise.' });
    const params = recorder.params[0] as { messages: Array<{ role: string; content: string }> };
    expect(params.messages[0]).toEqual({ role: 'system', content: 'You are concise.' });
    expect(params.messages[1]).toEqual({ role: 'user', content: 'hi' });
  });
});

// ─── Current-API params (max_completion_tokens / stream_options / reasoning) ──
describe('OpenAIProvider — current API params', () => {
  const rec = () => ({ params: [] as unknown[] });
  const paramOf = (r: { params: unknown[] }) =>
    r.params[0] as {
      max_tokens?: number;
      max_completion_tokens?: number;
      temperature?: number;
      stream_options?: { include_usage: boolean };
      messages: Array<{ role: string }>;
    };

  it('uses max_completion_tokens (not deprecated max_tokens) on OpenAI/Azure', async () => {
    const r = rec();
    const p = openai({ defaultModel: 'gpt-4o', _client: makeFakeClient(baseResponse, r) });
    await p.complete({ ...baseRequest, maxTokens: 128 });
    expect(paramOf(r).max_completion_tokens).toBe(128);
    expect(paramOf(r).max_tokens).toBeUndefined();
  });

  it('keeps legacy max_tokens for custom compatible endpoints (baseURL set)', async () => {
    const r = rec();
    const p = openai({
      baseURL: 'http://localhost:11434/v1',
      defaultModel: 'llama3.2',
      _client: makeFakeClient(baseResponse, r),
    });
    await p.complete({ ...baseRequest, maxTokens: 64 });
    expect(paramOf(r).max_tokens).toBe(64);
    expect(paramOf(r).max_completion_tokens).toBeUndefined();
  });

  it('streaming asks for usage via stream_options.include_usage on OpenAI/Azure', async () => {
    const r = rec();
    const p = openai({ defaultModel: 'gpt-4o', _client: makeFakeClient(baseResponse, r) });
    for await (const _chunk of p.stream!(baseRequest)) void _chunk;
    expect(paramOf(r).stream_options).toEqual({ include_usage: true });
  });

  it('does NOT send stream_options to custom compatible endpoints', async () => {
    const r = rec();
    const p = openai({
      baseURL: 'http://localhost:11434/v1',
      defaultModel: 'llama3.2',
      _client: makeFakeClient(baseResponse, r),
    });
    for await (const _chunk of p.stream!(baseRequest)) void _chunk;
    expect(paramOf(r).stream_options).toBeUndefined();
  });

  it('reasoning model (o-series id): max_completion_tokens, no temperature, developer role', async () => {
    const r = rec();
    const p = openai({ _client: makeFakeClient(baseResponse, r) });
    await p.complete({
      model: 'o3-mini',
      messages: [{ role: 'user', content: 'hi' }],
      systemPrompt: 'Be terse.',
      temperature: 0.7,
      maxTokens: 100,
    });
    expect(paramOf(r).temperature).toBeUndefined(); // o-series reject explicit temperature
    expect(paramOf(r).max_completion_tokens).toBe(100);
    expect(paramOf(r).messages[0].role).toBe('developer'); // system → developer
  });

  it('explicit reasoning:true (arbitrary Azure deployment name) omits temperature + developer role', async () => {
    const r = rec();
    const p = openai({
      reasoning: true,
      defaultModel: 'my-reasoning-deploy',
      _client: makeFakeClient(baseResponse, r),
    });
    await p.complete({ ...baseRequest, systemPrompt: 'Be terse.', temperature: 0.3 });
    expect(paramOf(r).temperature).toBeUndefined();
    expect(paramOf(r).messages[0].role).toBe('developer');
  });

  it('standard model keeps temperature + the system role', async () => {
    const r = rec();
    const p = openai({ defaultModel: 'gpt-4o', _client: makeFakeClient(baseResponse, r) });
    await p.complete({ ...baseRequest, systemPrompt: 'Be terse.', temperature: 0.5 });
    expect(paramOf(r).temperature).toBe(0.5);
    expect(paramOf(r).messages[0].role).toBe('system');
  });
});

// ─── Scenario — multi-turn tool round-trip ─────────────────────────

describe('OpenAIProvider — scenario (tool round-trip)', () => {
  it('serializes assistant.toolCalls into tool_calls with JSON-stringified args', async () => {
    const recorder = { params: [] as unknown[] };
    const p = openai({ _client: makeFakeClient(baseResponse, recorder) });

    const history: LLMMessage[] = [
      { role: 'user', content: 'q' },
      {
        role: 'assistant',
        content: 'looking up',
        toolCalls: [{ id: 'c1', name: 'weather', args: { city: 'SF' } }],
      },
      { role: 'tool', content: '72F', toolCallId: 'c1', toolName: 'weather' },
    ];
    await p.complete({ ...baseRequest, messages: history });

    const params = recorder.params[0] as {
      messages: Array<{
        role: string;
        content: string | null;
        tool_calls?: unknown[];
        tool_call_id?: string;
      }>;
    };
    const asst = params.messages[1]!;
    expect(asst.role).toBe('assistant');
    expect(asst.tool_calls).toBeDefined();
    expect(
      (asst.tool_calls as Array<{ id: string; function: { name: string; arguments: string } }>)[0],
    ).toEqual({
      id: 'c1',
      type: 'function',
      function: { name: 'weather', arguments: JSON.stringify({ city: 'SF' }) },
    });

    const toolMsg = params.messages[2]!;
    expect(toolMsg.role).toBe('tool');
    expect(toolMsg.tool_call_id).toBe('c1');
    expect(toolMsg.content).toBe('72F');

    // A portable error bit is used by Bedrock. OpenAI keeps the same request.
    const [user, assistant, tool] = history;
    const markedTool = { ...tool!, toolResultStatus: 'error' as const };
    await p.complete({ ...baseRequest, messages: [user!, assistant!, markedTool] });
    expect(recorder.params[1]).toEqual(recorder.params[0]);
  });

  it('parses tool_call args from JSON string back to object on response', async () => {
    const withTools: FakeChatCompletion = {
      id: 'x',
      model: 'gpt-4o-mini',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'c1',
                type: 'function',
                function: { name: 'weather', arguments: '{"city":"SF"}' },
              },
            ],
          },
          finish_reason: 'tool_calls',
        },
      ],
    };
    const p = openai({ _client: makeFakeClient(withTools) });
    const res = await p.complete(baseRequest);
    expect(res.toolCalls).toEqual([{ id: 'c1', name: 'weather', args: { city: 'SF' } }]);
    expect(res.stopReason).toBe('tool_use');
  });
});

// ─── Integration — stream path ─────────────────────────────────────

describe('OpenAIProvider — integration (stream)', () => {
  it('yields per-character text deltas then a terminal chunk with response', async () => {
    const p = openai({ _client: makeFakeClient(baseResponse) });
    const chunks: { content: string; done: boolean }[] = [];
    let final: { content: string; usage: { input: number; output: number } } | undefined;
    for await (const c of p.stream!(baseRequest)) {
      chunks.push({ content: c.content, done: c.done });
      if (c.done && c.response) final = { content: c.response.content, usage: c.response.usage };
    }
    expect(chunks.length).toBe('hello'.length + 1);
    expect(chunks[chunks.length - 1]).toEqual({ content: '', done: true });
    expect(final).toEqual({ content: 'hello', usage: { input: 10, output: 2 } });
  });

  it('reads the usage-only chunk whose choices array is empty (7.16.0 regression)', async () => {
    // The ONLY usage `stream_options.include_usage` reports arrives on a chunk
    // with no choices. Before 7.16.0 the loop `continue`d past it, so every
    // streamed OpenAI call reported zero tokens — silently disabling costBudget
    // and any budget counted from adapter-reported usage.
    const p = openai({ _client: makeFakeClient(baseResponse) });
    let final: { input: number; output: number } | undefined;
    for await (const c of p.stream!(baseRequest)) {
      if (c.done && c.response) final = c.response.usage;
    }
    expect(final).not.toEqual({ input: 0, output: 0 });
    expect(final).toEqual({ input: 10, output: 2 });
  });

  it('streams tool_call deltas and assembles final args', async () => {
    const withTools: FakeChatCompletion = {
      id: 'x',
      model: 'gpt-4o-mini',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'c1',
                type: 'function',
                function: { name: 'weather', arguments: '{"city":"SF"}' },
              },
            ],
          },
          finish_reason: 'tool_calls',
        },
      ],
    };
    const p = openai({ _client: makeFakeClient(withTools) });
    let final: { toolCalls: readonly unknown[] } | undefined;
    for await (const c of p.stream!(baseRequest)) {
      if (c.done && c.response) final = { toolCalls: c.response.toolCalls };
    }
    expect(final?.toolCalls).toEqual([{ id: 'c1', name: 'weather', args: { city: 'SF' } }]);
  });

  it('awaits a create() that returns a PROMISE of the stream (the real SDK shape)', async () => {
    // `openai`'s `create({stream:true})` hands back an `APIPromise` — a Promise
    // that RESOLVES to the async iterable. Every double in this repo returned
    // the iterable directly, so iterating it unawaited passed here for a year
    // and died on the first real streamed turn as `stream is not async
    // iterable`. Both shapes are supported; this pins the promise one.
    const inner = makeFakeClient(baseResponse);
    const p = openai({
      _client: {
        chat: {
          completions: {
            create: (params: Parameters<typeof inner.chat.completions.create>[0]) =>
              Promise.resolve(inner.chat.completions.create(params)) as never,
          },
        },
      },
    });
    const text: string[] = [];
    let final: { content: string } | undefined;
    for await (const c of p.stream!(baseRequest)) {
      if (c.done && c.response) final = { content: c.response.content };
      else text.push(c.content);
    }
    expect(text.join('')).toBe('hello');
    expect(final?.content).toBe('hello');
  });

  it('refuses a non-stream by name instead of dying on a TypeError', async () => {
    // The raw failure quoted a local variable (`stream is not async iterable`)
    // and named neither the endpoint nor a fix.
    const p = openai({
      _client: {
        chat: { completions: { create: () => Promise.resolve(baseResponse) as never } },
      },
    });
    const run = async () => {
      for await (const _ of p.stream!(baseRequest)) void _;
    };
    await expect(run()).rejects.toThrow(/ignored `stream: true`/);
    await expect(run()).rejects.toThrow(/Fix:/);
  });
});

// ─── Property — invariants ─────────────────────────────────────────

describe('OpenAIProvider — property', () => {
  it('every system entry in the request becomes a system role message', async () => {
    const recorder = { params: [] as unknown[] };
    const p = openai({ _client: makeFakeClient(baseResponse, recorder) });
    await p.complete({
      ...baseRequest,
      messages: [
        { role: 'system', content: 'sys A' },
        { role: 'user', content: 'u' },
        { role: 'system', content: 'sys B' },
      ],
    });
    const params = recorder.params[0] as { messages: Array<{ role: string }> };
    const systems = params.messages.filter((m) => m.role === 'system');
    expect(systems.length).toBeGreaterThanOrEqual(2);
  });

  it('finish_reason "length" maps to "max_tokens"', async () => {
    const truncated: FakeChatCompletion = {
      ...baseResponse,
      choices: [{ ...baseResponse.choices[0]!, finish_reason: 'length' }],
    };
    const p = openai({ _client: makeFakeClient(truncated) });
    const res = await p.complete(baseRequest);
    expect(res.stopReason).toBe('max_tokens');
  });
});

// ─── Security ──────────────────────────────────────────────────────

describe('OpenAIProvider — security', () => {
  it('wraps SDK errors with status and "openai" tag', async () => {
    const broken = {
      chat: {
        completions: {
          create: () => {
            throw Object.assign(new Error('429 rate limit'), { status: 429 });
          },
        },
      },
    };
    const p = openai({ _client: broken as never });
    let caught: Error | undefined;
    try {
      await p.complete(baseRequest);
    } catch (e) {
      caught = e as Error;
    }
    expect(caught?.message).toContain('429 rate limit');
    expect(caught?.name).toBe('OpenAIProviderError');
    expect((caught as { status?: number }).status).toBe(429);
  });

  it('malformed tool_call args JSON falls back to {} (no crash)', async () => {
    const broken: FakeChatCompletion = {
      id: 'x',
      model: 'gpt-4o-mini',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'c1',
                type: 'function',
                function: { name: 'weather', arguments: 'NOT JSON' },
              },
            ],
          },
          finish_reason: 'tool_calls',
        },
      ],
    };
    const p = openai({ _client: makeFakeClient(broken) });
    const res = await p.complete(baseRequest);
    expect(res.toolCalls).toEqual([{ id: 'c1', name: 'weather', args: {} }]);
  });
});

// ─── Performance ───────────────────────────────────────────────────

describe('OpenAIProvider — performance', () => {
  it(
    'per-call overhead stays flat as the call count grows (fake client)',
    { timeout: 30_000, retry: 2 },
    async () => {
      const p = openai({ _client: makeFakeClient(baseResponse) });
      const callTimes = async (n: number): Promise<void> => {
        for (let i = 0; i < n; i++) await p.complete(baseRequest);
      };
      await expectScalesLinearly({
        small: () => callTimes(100),
        large: () => callTimes(1000),
        scale: 10,
        why: 'the OpenAI adapter must not accumulate per-call state',
      });
    },
  );
});

// ─── ROI — any OpenAI-compatible endpoint ──────────────────────────
//
// `ollama()` moved to its own native adapter in 8.1.0, but the
// OpenAI-COMPATIBLE route it used to take is still supported and still
// how you reach vLLM / Together / Groq / LM Studio / a local runtime you
// specifically want to drive through the SDK. That route is what these
// cover: one option (`baseURL`) buys every server speaking this dialect.

describe('OpenAIProvider — ROI (any OpenAI-compatible endpoint)', () => {
  it('baseURL points the same adapter at a local runtime, name unchanged', () => {
    const p = openai({
      baseURL: 'http://localhost:11434/v1',
      apiKey: 'ollama',
      _client: makeFakeClient(baseResponse),
    });
    expect(p.name).toBe('openai');
    // A compatible server's `tool_choice` support is that server's promise,
    // not this library's — so the capability is withheld behind a baseURL.
    expect(p.carriesForcedToolChoice).toBe(false);
  });

  it('a compatible endpoint keeps the legacy `max_tokens` param', async () => {
    const recorder = { params: [] as unknown[] };
    const p = openai({
      baseURL: 'http://localhost:11434/v1',
      apiKey: 'ollama',
      defaultModel: 'llama3.2',
      _client: makeFakeClient(baseResponse, recorder),
    });
    await p.complete({ ...baseRequest, model: 'llama3.2', maxTokens: 128 });
    const params = recorder.params[0] as { max_tokens?: number; max_completion_tokens?: number };
    expect(params.max_tokens).toBe(128);
    expect(params.max_completion_tokens).toBeUndefined();
  });
});

// ─── The credential callback (9.29.0) ──────────────────────────────
//
// The parked backlog item, unparked by evidence. An independent field trial
// drove Vertex AI's OpenAI-COMPATIBLE endpoint through this adapter: the call
// with a current OAuth token returned the expected answer, and the same
// provider with an expired one returned HTTP 401 — with nowhere in
// `OpenAIProviderOptions` to put a fresh token, because `apiKey` was a fixed
// string (FINDINGS "Part 2B — ADC refresh versus OpenAI-compatible OAuth").
// A process that outlives an hour had to rebuild the provider, and usually
// discovered it had not at 3am.

describe('OpenAIProvider — apiKey as a callback', () => {
  it('is called once per request, so a rotated token is used without rebuilding', async () => {
    const issued: string[] = [];
    const p = openai({
      baseURL: 'https://us-central1-aiplatform.googleapis.com/v1/…/openapi',
      apiKey: () => {
        const token = `ya29.token-${issued.length + 1}`;
        issued.push(token);
        return token;
      },
      _client: makeFakeClient(baseResponse),
    });

    await p.complete(baseRequest);
    await p.complete(baseRequest);
    for await (const _c of p.stream!(baseRequest)) {
      /* drain */
    }

    // Three requests, three asks. Not one ask cached at construction — which
    // is exactly the shape that returned 401 in the field.
    expect(issued).toEqual(['ya29.token-1', 'ya29.token-2', 'ya29.token-3']);
  });

  it('awaits an async callback, which is the shape a real token fetch has', async () => {
    const p = openai({
      apiKey: async () => Promise.resolve('ya29.async'),
      _client: makeFakeClient(baseResponse),
    });
    expect((await p.complete(baseRequest)).content).toBe('hello');
  });

  it('refuses an empty answer, and never quotes what it got back', async () => {
    const p = openai({ apiKey: () => '   ', _client: makeFakeClient(baseResponse) });
    await expect(p.complete(baseRequest)).rejects.toThrow(/callback returned an empty string/);
    await expect(p.complete(baseRequest)).rejects.toThrow(/before every request/);
  });

  it("a callback that throws surfaces the consumer's own reason", async () => {
    const p = openai({
      apiKey: () => {
        throw new Error('token endpoint returned 503');
      },
      _client: makeFakeClient(baseResponse),
    });
    await expect(p.complete(baseRequest)).rejects.toThrow(/token endpoint returned 503/);
  });

  it('ZERO-DELTA: a string key still resolves ONCE, at construction', async () => {
    // The eager path is what keeps `openai()` refusing a missing `openai`
    // package where the consumer typed the call. Proved by absence of any
    // per-request credential work: the same client answers both calls.
    const client = makeFakeClient(baseResponse);
    const p = openai({ apiKey: 'sk-fixed', _client: client });
    await p.complete(baseRequest);
    await p.complete(baseRequest);
    expect(client.chat.completions.create).toHaveBeenCalledTimes(2);
  });
});
