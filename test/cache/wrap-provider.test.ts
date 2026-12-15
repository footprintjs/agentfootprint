import { describe, expect, it } from 'vitest';
import { Agent, receiptAt, type LLMProvider, type LLMResponse } from '../../src/index.js';
import { invokeModelGateway, wrapProvider, type ProviderNext } from '../../src/doors/providers.js';
import { withFallback, withRetry } from '../../src/doors/resilience.js';

const model = 'us.anthropic.claude-sonnet-4-6';
const asked = 'invoke-model-gateway';
const sample = { source: 'view', revision: 'v1', text: 'private-text' };
const local: LLMResponse = {
  content: 'local',
  toolCalls: [],
  usage: { input: 0, output: 0 },
  stopReason: 'end_turn',
};
const reply = {
  role: 'assistant',
  model,
  id: 'fixture',
  content: [{ type: 'text', text: 'ok' }],
  stop_reason: 'end_turn',
  usage: { input_tokens: 5, output_tokens: 1 },
};
const events = [
  { type: 'message_start', message: { ...reply, content: [] } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
  { type: 'message_stop' },
];

function fixture(stream = false, busy = false) {
  const state = {
    model,
    reads: 0,
    allowed: true,
    key: async () => 'fixture',
    sent: [] as { url: string; body: string }[],
  };
  const gateway = invokeModelGateway({
    baseUrl: 'https://example.invalid',
    apiKeyHeader: 'x-api-key',
    get model() {
      return state.model;
    },
    apiKey: () => state.key(),
    fetch: async (url, init) => {
      state.sent.push({ url: String(url), body: String(init?.body) });
      if (busy && state.sent.length === 1) return new Response('busy', { status: 429 });
      if (String(url).endsWith('/invoke')) return Response.json(reply);
      return new Response(
        events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join(''),
        {
          headers: { 'content-type': 'text/event-stream' },
        },
      );
    },
  });
  const base: LLMProvider = {
    ...gateway,
    stream: stream ? gateway.stream : undefined,
    promptCaching: { mode: 'breakpoints', maxBreakpoints: 4, reportsUsage: true },
  };
  function make(provider: LLMProvider) {
    return Agent.create({ provider, model: asked, recordUsageReceipts: true })
      .configure(() => ({
        currentTurnData: () => {
          state.reads++;
          return state.allowed ? sample : undefined;
        },
      }))
      .build();
  }
  return { state, base, make };
}

describe.each([false, true])('wrapProvider streaming=%s', (stream) => {
  it('forwards one recipient and all hooks across gates, retries and response inspection', async () => {
    const { base, state, make } = fixture(stream, true);
    const signals: (AbortSignal | undefined)[] = [];
    const gate = wrapProvider(base, {
      async complete(req, next) {
        await Promise.resolve();
        signals.push(req.signal);
        return next.complete(req);
      },
      ...(stream && {
        async *stream(req, next) {
          await Promise.resolve();
          signals.push(req.signal);
          yield* next.stream!(req);
        },
      }),
    });
    const provider = wrapProvider(withRetry(gate, { maxAttempts: 2, initialDelayMs: 0 }), {
      name: 'wrapped',
      async complete(req, next) {
        expect(req.model).toBe(asked);
        signals.push(req.signal);
        expect(JSON.stringify(req)).not.toContain(sample.text);
        expect(Object.isFrozen(req.messages[0])).toBe(true);
        return next.complete();
      },
      ...(stream && {
        async *stream(req, next) {
          expect(req.model).toBe(asked);
          signals.push(req.signal);
          expect(JSON.stringify(req)).not.toContain(sample.text);
          const buffered = [];
          for await (const chunk of next.stream!()) buffered.push(chunk);
          expect(buffered.at(-1)?.response?.content).toBe('ok');
          yield* buffered;
        },
      }),
    });
    const agent = make(provider);
    const signal = new AbortController().signal;
    expect(await agent.run('question', { signal })).toBe('ok');
    expect(provider.promptCaching).toBe(base.promptCaching);
    expect(provider.thinkingBinding).toBe(base.thinkingBinding);
    expect(provider.supportsForcedToolChoice).toBe(base.supportsForcedToolChoice);
    expect(signals).toHaveLength(3);
    expect(signals[0]).toBeDefined();
    expect(signals.every((s) => s === signals[0])).toBe(true);
    expect(state.sent).toHaveLength(2);
    expect(state.sent[0]).toEqual(state.sent[1]);
    expect(state.sent[0].url).toContain(
      '/' + model + (stream ? '/invoke-with-response-stream' : '/invoke'),
    );
    expect(state.sent[0].body.split(sample.text)).toHaveLength(2);
    expect(state.reads).toBe(3);
    const usage = receiptAt(agent.getLastSnapshot(), 1)?.usage;
    expect(usage?.attempts).toMatchObject([
      { settlement: 'failed' },
      { settlement: 'response', model, reported: { input: 5, output: 1 } },
    ]);
    expect(JSON.stringify(agent.checkpoint())).not.toContain(sample.text);
  });

  it('counts a local answer as not dispatched, including an unstarted delegated iterator', async () => {
    const { base, state, make } = fixture(stream);
    let saved: ProviderNext;
    let pending: AsyncIterator<unknown> | undefined;
    const provider = wrapProvider(base, {
      async complete(_request, next) {
        saved = next;
        return local;
      },
      ...(stream && {
        async *stream(_request, next) {
          saved = next;
          pending = next.stream!()[Symbol.asyncIterator]();
          yield { content: '', done: true, tokenIndex: 0, response: local };
        },
      }),
    });
    const agent = make(provider);
    expect(await agent.run('question')).toBe('local');
    expect(receiptAt(agent.getLastSnapshot(), 1)?.usage?.attempts).toMatchObject([
      { settlement: 'not-dispatched' },
    ]);
    await expect(saved!.complete()).rejects.toThrow(/current turn data/i);
    if (stream) await expect(pending!.next()).rejects.toThrow(/current turn data/i);
    expect(state.sent).toHaveLength(0);
  });

  it('refuses a changed or revoked reader on retry', async () => {
    const { base, state, make } = fixture(stream, true);
    const provider = withRetry(wrapProvider(base, {}), {
      maxAttempts: 3,
      initialDelayMs: 0,
      shouldRetry: () => true,
      onRetry: () => {
        state.allowed = false;
      },
    });
    const agent = make(provider);
    await expect(agent.run('question')).rejects.toThrow(/current turn data/i);
    expect(state.sent).toHaveLength(1);
    expect(state.reads).toBe(3);
    expect(receiptAt(agent.getLastSnapshot(), 1)?.usage?.attempts).toMatchObject([
      { settlement: 'failed' },
      { settlement: 'not-dispatched' },
    ]);
  });
});

describe('single-recipient delegation', () => {
  it('can complete a streaming request through the same recipient', async () => {
    const { base, state, make } = fixture(true);
    const provider = wrapProvider(base, {
      async *stream(_request, next) {
        yield { done: true, response: await next.complete(), content: '', tokenIndex: 0 };
      },
    });
    expect(await make(provider).run('question')).toBe('ok');
    expect(state.sent).toHaveLength(1);
    expect(state.sent[0].url.endsWith('/invoke')).toBe(true);
    expect(state.sent[0].body).toContain(sample.text);
  });

  it('permits ordinary rewrites and forwards hooks without exposing private provider fields', async () => {
    const reports: unknown[] = [];
    class Provider {
      readonly name = 'custom';
      readonly privateField = 'not a declaration';
      get carriesForcedToolChoice() {
        return true;
      }
      complete: LLMProvider['complete'] = async (request, hooks) => {
        expect(this.name).toBe('custom');
        hooks?.onUsageReported?.({ inputBasis: 'fresh', final: true, output: 1 });
        return { ...local, content: request.model };
      };
    }
    const provider = wrapProvider(new Provider(), {
      complete: (req, next) => next.complete({ ...req, model: 'other' }),
    });
    const result = await provider.complete(
      { model, messages: [] },
      {
        onUsageReported: (usage) => reports.push(usage),
      },
    );
    expect(provider.carriesForcedToolChoice).toBe(true);
    expect(provider).not.toHaveProperty('privateField');
    expect(provider.stream).toBeUndefined();
    expect(result.content).toBe('other');
    expect(reports).toHaveLength(1);
  });

  it('does not qualify an opaque callback, changed callable pair or fallback', async () => {
    const { base, state, make } = fixture(true);
    const other = fixture(true);
    for (const inner of [
      withFallback(base, other.base),
      { ...base, complete: base.complete.bind(base) },
      { ...base, stream: other.base.stream },
    ]) {
      const agent = make(wrapProvider(inner, { complete: async () => local }));
      await expect(agent.run('question')).rejects.toThrow(/current turn data/i);
    }
    expect(state.reads).toBe(0);
    expect(state.sent).toHaveLength(0);
    expect(other.state.sent).toHaveLength(0);
  });

  it.each(['recipient', 'effective', 'requested', 'signal', 'rewrite', 'revocation', 'abort'])(
    'refuses a changed %s after an asynchronous gate',
    async (kind) => {
      const { base, state, make } = fixture();
      const other = fixture();
      const abort = new AbortController();
      const provider = wrapProvider(base, {
        async complete(req, next) {
          await Promise.resolve();
          if (kind === 'recipient') base.complete = other.base.complete;
          if (kind === 'effective') state.model = 'us.anthropic.claude-haiku-4-5';
          if (kind === 'requested') return next.complete({ ...req, model });
          if (kind === 'signal') return next.complete({ ...req, signal: undefined });
          if (kind === 'rewrite') return next.complete({ ...req, messages: [] });
          if (kind === 'revocation') state.allowed = false;
          if (kind === 'abort') abort.abort();
          return next.complete();
        },
      });
      await expect(make(provider).run('question', { signal: abort.signal })).rejects.toThrow();
      expect(state.sent).toHaveLength(0);
      expect(other.state.sent).toHaveLength(0);
    },
  );

  it('blocks a second delegation without hiding the first send', async () => {
    const { base, state, make } = fixture();
    const provider = wrapProvider(base, {
      async complete(_request, next) {
        await next.complete();
        await expect(next.complete()).rejects.toThrow(/current turn data/i);
        return local;
      },
    });
    const agent = make(provider);
    expect(await agent.run('question')).toBe('local');
    expect(receiptAt(agent.getLastSnapshot(), 1)?.usage?.attempts).toMatchObject([
      { settlement: 'response', reported: { input: 5, output: 1 } },
    ]);
    expect(state.sent).toHaveLength(1);
  });
});

describe('delegation lifetime', () => {
  it('retires an abandoned nested completion during an asynchronous key wait', async () => {
    const { state, make, base } = fixture();
    let release!: (key: string) => void;
    state.key = () =>
      new Promise<string>((resolve) => {
        release = resolve;
      });
    let outstanding!: Promise<LLMResponse>;
    const provider = wrapProvider(wrapProvider(base, {}), {
      async complete(_request, next) {
        outstanding = next.complete();
        return local;
      },
    });
    await expect(make(provider).run('question')).rejects.toThrow(/current turn data/i);
    release('fixture');
    await expect(outstanding).rejects.toThrow(/current turn data/i);
    expect(state.reads).toBe(1);
    expect(state.sent).toHaveLength(0);
  });

  it('closes the stream continuation before handler cleanup can reuse it', async () => {
    const { state, make, base } = fixture(true);
    let closed = false;
    const provider = wrapProvider(base, {
      async *stream(_request, next) {
        try {
          yield { done: true, response: local, content: '', tokenIndex: 0 };
        } finally {
          await expect(next.complete()).rejects.toThrow(/current turn data/i);
          closed = true;
        }
      },
    });
    expect(await make(provider).run('question')).toBe('local');
    expect(closed).toBe(true);
    expect(state.sent).toHaveLength(0);
  });

  it.each(['terminal', 'end'])(
    'a missing stream response at %s never replays through completion',
    async (end) => {
      const { state, make, base } = fixture(true);
      const provider = wrapProvider(base, {
        async *stream(_request, next) {
          for await (const chunk of next.stream!()) {
            if (!chunk.done) yield chunk;
            else if (end === 'terminal') yield { ...chunk, response: undefined };
          }
        },
      });
      await expect(make(provider).run('question')).rejects.toThrow(/current turn data/i);
      expect(state.sent).toHaveLength(1);
    },
  );

  it.each(['swap', 'remove stream', 'replace binding'])(
    'rejects %s during backoff',
    async (change) => {
      const { state, make, base } = fixture(true, true);
      const other = fixture(true);
      const provider = withRetry(wrapProvider(base, {}), {
        maxAttempts: 2,
        initialDelayMs: 0,
        onRetry: () => {
          if (change === 'swap') Object.assign(base, other.base);
          if (change === 'remove stream') delete base.stream;
          if (change === 'replace binding')
            Object.assign(base, { thinkingBinding: other.base.thinkingBinding });
        },
      });
      await expect(make(provider).run('question')).rejects.toThrow(/current turn data/i);
      expect(state.sent).toHaveLength(1);
      expect(other.state.sent).toHaveLength(0);
    },
  );
});
