import * as loader from '../../src/lib/lazyRequire.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Agent, defineTool, epochAt, receiptAt } from '../../src/index.js';
import { questionUsage, recordRun, type UsageRateCard } from '../../src/observe.js';
import {
  azureOpenai,
  foundry,
  bedrock,
  openai,
  invokeModelGateway,
  type LLMProvider,
  type ReportedUsage,
} from '../../src/providers.js';
import { withRetry } from '../../src/resilience/index.js';

const GATEWAY = 'invoke-model-gateway';
const MODEL = 'fixture-model';
const REPORTED = {
  model: MODEL,
  inputBasis: 'fresh',
  input: 100,
  output: 20,
  cacheRead: 40,
  cacheWrite: 10,
  final: true,
} as const;
const RATE_CARD: UsageRateCard = {
  table: {
    name: 'fixture-list',
    pricePerToken: (_model, kind) =>
      ({ input: 1, output: 2, cacheRead: 3, cacheWrite: 4 }[kind] / 1e6),
  },
  source: 'fixture rates',
  effectiveDate: '2026-01-01',
};

function gateway(fetch: NonNullable<Parameters<typeof invokeModelGateway>[0]['fetch']>) {
  return invokeModelGateway({
    baseUrl: 'https://fixture.invalid',
    apiKey: 'fixture',
    apiKeyHeader: 'x-key',
    model: MODEL,
    fetch,
  });
}

function gatewayResponse(input = 100) {
  return Response.json({
    id: 'message-1',
    model: MODEL,
    content: [{ type: 'text', text: 'done' }],
    stop_reason: 'end_turn',
    usage: {
      input_tokens: input,
      output_tokens: 20,
      cache_read_input_tokens: 40,
      cache_creation_input_tokens: 10,
    },
  });
}

async function run(
  provider: LLMProvider,
  enabled = true,
  model = GATEWAY,
  reactMode?: 'dynamic-grouped',
) {
  const agent = Agent.create({
    provider,
    model,
    ...(reactMode && { reactMode }),
    ...(enabled && { recordUsageReceipts: true }),
  })
    .system('Answer the fixture question.')
    .build();
  const recorder = recordRun(agent);
  try {
    expect(await agent.run({ message: 'What changed?' })).toBe('done');
    const before = agent.getLastSnapshot();
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    expect(questionUsage([saved])).toEqual(questionUsage([before]));
    return { before, saved };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

async function captureTwoCalls() {
  let sent = 0;
  const provider: LLMProvider = {
    name: 'fixture-provider',
    async complete(_request, hooks) {
      sent++;
      const model = sent === 1 ? 'first-route' : 'second-route';
      const input = sent === 1 ? 10 : 41;
      hooks?.onUsageReported?.({
        model,
        inputBasis: 'fresh',
        input,
        output: 3,
        cacheRead: 0,
        cacheWrite: 0,
        final: true,
      });
      return {
        content: sent === 1 ? '' : 'done',
        toolCalls: sent === 1 ? [{ id: 'read-1', name: 'read', args: {} }] : [],
        usage: { input, output: 3 },
        stopReason: sent === 1 ? 'tool_use' : 'stop',
      };
    },
  };
  const agent = Agent.create({ provider, model: MODEL, recordUsageReceipts: true })
    .tool(
      defineTool({
        name: 'read',
        description: 'Read the fixture value.',
        inputSchema: { type: 'object' },
        execute: () => 'fixture value',
      }),
    )
    .build();
  const recorder = recordRun(agent);
  try {
    expect(await agent.run({ message: 'Read the value.' })).toBe('done');
    return JSON.parse(JSON.stringify(recorder.toRecording()));
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

describe('question usage receipts', () => {
  it('joins saved gateway usage and prices fresh input, reads and writes once', async () => {
    const provider = gateway(async () => gatewayResponse());
    const { before, saved } = await run({ ...provider, stream: undefined });
    const receipt = receiptAt(before, 1)!;
    const result = questionUsage([saved, before], {
      rateCardFor: (route, model) => {
        expect([route, model]).toEqual([GATEWAY, MODEL]);
        return RATE_CARD;
      },
    });
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0]!.key).toEqual({
      runId: receipt.basis.runId,
      epoch: receipt.basis.epoch,
    });
    expect(result.calls[0]!.attempts[0]).toMatchObject({
      ordinal: 1,
      provider: GATEWAY,
      model: MODEL,
      settlement: 'response',
      reported: REPORTED,
      estimate: {
        complete: true,
        rateCard: {
          name: 'fixture-list',
          source: 'fixture rates',
          effectiveDate: '2026-01-01',
        },
      },
    });
    expect(result.tokens.inputTotal).toEqual({ known: 150, incomplete: 0 });
    expect(result.tokens.freshInput).toEqual({ known: 100, incomplete: 0 });
    expect(result.usd.known).toBeCloseTo(300 / 1e6);
    expect(questionUsage([saved]).usd).toEqual({ known: null, incomplete: 1 });
  });

  it('uses final gateway SSE counts and keeps missing counts distinct from a reported zero', async () => {
    const events = [
      {
        type: 'message_start',
        message: {
          id: 'm',
          usage: { input_tokens: 12, output_tokens: 1, cache_read_input_tokens: 0 },
        },
      },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'done' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
      { type: 'message_stop' },
    ];
    const provider = gateway(async (url) => {
      expect(String(url)).toContain('invoke-with-response-stream');
      return new Response(events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''), {
        headers: { 'content-type': 'text/event-stream' },
      });
    });
    const { saved } = await run(provider);
    const result = questionUsage([saved], { rateCardFor: () => RATE_CARD });
    expect(result.tokens.output).toEqual({ known: 5, incomplete: 0 });
    expect(result.tokens.cacheRead).toEqual({ known: 0, incomplete: 0 });
    expect(result.tokens.cacheWrite).toEqual({ known: null, incomplete: 1 });
    expect(result.usd.known).toBeCloseTo(22 / 1e6);
    expect(result.usd.incomplete).toBe(1);
  });

  it('counts a failed gateway attempt once and leaves the unreported bill unknown', async () => {
    let sends = 0;
    const provider = gateway(async () => {
      sends++;
      return sends === 1
        ? new Response('temporarily unavailable', { status: 503 })
        : gatewayResponse();
    });
    const { saved } = await run(
      withRetry({ ...provider, stream: undefined }, { maxAttempts: 2, initialDelayMs: 0 }),
    );
    expect(sends).toBe(2);
    const result = questionUsage([saved], { rateCardFor: () => RATE_CARD });
    expect(
      result.calls[0]!.attempts.map(({ provider, settlement }) => [provider, settlement]),
    ).toEqual([
      [GATEWAY, 'failed'],
      [GATEWAY, 'response'],
    ]);
    expect(result.tokens.output).toEqual({ known: 20, incomplete: 1 });
    expect(result.usd.known).toBeCloseTo(300 / 1e6);
    expect(result.usd.incomplete).toBe(1);
  });

  it('includes known usage from a failed retry and excludes cache and reasoning overlap', async () => {
    let calls = 0;
    const inclusive: ReportedUsage = {
      inputBasis: 'total',
      input: 20,
      output: 9,
      cacheRead: 5,
      cacheWrite: 0,
      thinking: 3,
      final: true,
    };
    const provider = withRetry(
      {
        name: 'fixture-provider',
        async complete(_request, hooks) {
          calls++;
          hooks?.onUsageReported?.({ ...inclusive, output: 1, final: false });
          hooks?.onUsageReported?.(inclusive);
          if (calls === 1) throw Error('fixture reply rejected');
          return {
            content: 'done',
            toolCalls: [],
            usage: { input: 20, output: 9 },
            stopReason: 'stop',
          };
        },
      },
      { maxAttempts: 2, initialDelayMs: 0 },
    );
    const { saved } = await run(provider, true, MODEL);
    const result = questionUsage([saved], { rateCardFor: () => RATE_CARD });
    expect(result.calls[0]!.attempts).toHaveLength(2);
    expect(result.tokens.inputTotal).toEqual({ known: 40, incomplete: 0 });
    expect(result.tokens.freshInput).toEqual({ known: 30, incomplete: 0 });
    expect(result.tokens.output).toEqual({ known: 18, incomplete: 0 });
    expect(result.tokens.thinking).toEqual({ known: 6, incomplete: 0 });
    expect(result.usd.known).toBeCloseTo(96 / 1e6);
    expect(result.usd.incomplete).toBe(0);
  });

  describe('price a saved OpenAI-compatible reply only under the resolved billing contract', () => {
    let cached: number | undefined;
    let usedStream: boolean | undefined;
    // The SDK resolves the environment when constructing each client. A rotating
    // credential can produce a different client on the very next request.
    class LocalClient {
      readonly baseURL: string;
      constructor({ baseURL }: { baseURL?: string } = {}) {
        this.baseURL = baseURL ?? process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1';
      }
      chat = {
        completions: {
          async create({ stream }: { stream?: boolean }) {
            usedStream = stream === true;
            const usage = {
              prompt_tokens: 100,
              completion_tokens: 20,
              prompt_tokens_details: { cached_tokens: cached },
              completion_tokens_details: { reasoning_tokens: 3 },
            };
            const reply = { id: 'fixture-call', model: MODEL };
            if (stream) {
              return (async function* () {
                yield {
                  ...reply,
                  choices: [{ index: 0, delta: { content: 'done' }, finish_reason: 'stop' }],
                };
                yield { ...reply, choices: [], usage };
              })();
            }
            return {
              ...reply,
              choices: [
                {
                  index: 0,
                  message: { role: 'assistant', content: 'done' },
                  finish_reason: 'stop',
                },
              ],
              usage,
            };
          },
        },
      };
    }

    beforeEach(() => {
      cached = 40;
      vi.stubEnv('OPENAI_BASE_URL', undefined);
      vi.spyOn(loader, 'lazyRequire').mockImplementation((name) => {
        if (name !== 'openai') throw Error('Unexpected dependency ' + name);
        return { OpenAI: LocalClient };
      });
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    });

    async function read(provider: LLMProvider, direct: boolean, stream = false) {
      usedStream = undefined;
      const { saved } = await run(
        stream ? provider : { ...provider, stream: undefined },
        true,
        MODEL,
        'dynamic-grouped',
      );
      expect(usedStream).toBe(stream);
      const result = questionUsage([saved], { rateCardFor: () => RATE_CARD });
      expect(result.calls).toHaveLength(1);
      expect(result.tokens.inputTotal).toEqual({ known: 100, incomplete: 0 });
      expect(result.tokens.thinking).toEqual({ known: 3, incomplete: 0 });
      expect(result.tokens.output).toEqual({ known: 20, incomplete: 0 });
      if (cached === 40 || cached === 0)
        expect(result.tokens.cacheRead).toEqual({ known: cached, incomplete: 0 });
      const unknown = { known: null, incomplete: 1 };
      expect(result.tokens.freshInput).toEqual(
        direct ? { known: 100 - cached!, incomplete: 0 } : unknown,
      );
      expect(result.tokens.cacheWrite).toEqual(direct ? { known: 0, incomplete: 0 } : unknown);
      expect(result.usd.known).toBeCloseTo(
        (40 + (direct ? 100 - cached! + 3 * cached! : 0)) / 1e6,
        10,
      );
      expect(result.usd.incomplete).toBe(direct ? 0 : 1);
      expect(result.calls[0]!.attempts[0]!.estimate?.complete).toBe(direct);
    }

    const baseURL = 'https://gateway.invalid/v1';
    it.each([false, true])(
      'distinguishes identical replies across routes, stream=%s',
      async (stream) => {
        await read(openai(), true, stream);
        await read(openai({ baseURL, streamUsage: true }), false, stream);
        await read(openai({ baseURL, legacyEndpoint: false }), false, stream);
        await read(openai({ baseURL: 'https://api.openai.com/v1' }), false, stream);
      },
    );
    it('rechecks the resolved endpoint when a changed credential rebuilds the client', async () => {
      let rotation = 0;
      const provider = openai({ apiKey: async () => String(++rotation) });
      await read(provider, true);
      vi.stubEnv('OPENAI_BASE_URL', baseURL);
      await read(provider, false);
      vi.stubEnv('OPENAI_BASE_URL', undefined);
      await read(provider, true);
    });
    it('keeps the contract of the existing client when an environment override disappears', async () => {
      vi.stubEnv('OPENAI_BASE_URL', baseURL);
      const provider = openai();
      vi.stubEnv('OPENAI_BASE_URL', undefined);
      await read(provider, false);
    });
    it('does not trust an injected client, even with a familiar URL', async () => {
      const _client = new LocalClient() as unknown as NonNullable<
        Parameters<typeof openai>[0]
      >['_client'];
      await read(openai({ _client }), false);
      await read(azureOpenai({ _client, deployment: MODEL }), false);
      const projectEndpoint = 'https://acct.services.ai.azure.com/api/projects/proj-1';
      await read(foundry({ _client, deployment: MODEL, projectEndpoint }), false);
    });
    it('allows zero reads without assuming zero writes for a gateway', async () => {
      cached = 0;
      await read(openai(), true);
      await read(openai({ baseURL }), false);
    });
    it.each([undefined, -1, 0.5, 101])(
      'refuses to infer writes from a missing or invalid cached share %s',
      async (n) => {
        cached = n;
        await read(openai(), false);
      },
    );
  });

  it('keeps Bedrock SDK stream and complete fallback attempts distinct', async () => {
    class Converse {
      constructor(readonly input: unknown) {}
    }
    class ConverseStream extends Converse {}
    const sent: string[] = [];
    const provider = bedrock({
      defaultModel: MODEL,
      _commands: { Converse, ConverseStream },
      _client: {
        async send(command) {
          sent.push((command as object).constructor.name);
          return command instanceof ConverseStream
            ? {}
            : {
                stopReason: 'end_turn',
                output: { message: { content: [{ text: 'done' }] } },
                usage: {
                  inputTokens: 9,
                  outputTokens: 3,
                  totalTokens: 12,
                  cacheReadInputTokens: 0,
                  cacheWriteInputTokens: 0,
                },
              };
        },
      },
    });
    const { saved } = await run(provider, true, 'bedrock');
    expect(sent).toEqual(['ConverseStream', 'Converse']);
    const result = questionUsage([saved], { rateCardFor: () => RATE_CARD });
    expect(
      result.calls[0]!.attempts.map(({ provider, model, settlement }) => [
        provider,
        model,
        settlement,
      ]),
    ).toEqual([
      ['bedrock', MODEL, 'no-response'],
      ['bedrock', MODEL, 'response'],
    ]);
    expect(result.tokens.freshInput).toEqual({ known: 9, incomplete: 1 });
    expect(result.tokens.cacheRead).toEqual({ known: 0, incomplete: 1 });
    expect(result.usd.known).toBeCloseTo(15 / 1e6);
  });

  it('rolls up two request epochs and keeps the unpriced call separate', async () => {
    const saved = await captureTwoCalls();
    const result = questionUsage([saved], {
      rateCardFor: (_provider, model) => (model === 'first-route' ? RATE_CARD : undefined),
    });
    expect(result.calls.map((call) => call.key.epoch)).toEqual([1, 2]);
    expect(result.calls.map((call) => call.attempts[0]?.model)).toEqual([
      'first-route',
      'second-route',
    ]);
    expect(result.tokens.inputTotal).toEqual({ known: 51, incomplete: 0 });
    expect(result.usd.known).toBeCloseTo(16 / 1e6);
    expect(result.usd.incomplete).toBe(1);
  });

  it('withholds a transplanted receipt before pricing and keeps the genuine duplicate once', async () => {
    const capture = async (input: number) => {
      const provider = gateway(async () => gatewayResponse(input));
      return run({ ...provider, stream: undefined });
    };
    const { saved } = await capture(10);
    const { saved: other } = await capture(99);
    const own = receiptAt(saved.snapshot, 1)!;
    const foreign = receiptAt(other.snapshot, 1)!;
    expect(foreign.basis.runId).not.toBe(own.basis.runId);
    const crossed = JSON.parse(
      JSON.stringify(saved, (_key, value) =>
        value?.basis?.runId === own.basis.runId && value.basis.epoch === 1 && value.usage
          ? foreign
          : value,
      ),
    );
    expect(crossed.snapshot.runId).toBe(own.basis.runId);
    expect(receiptAt(crossed.snapshot, 1)?.basis.runId).toBe(foreign.basis.runId);
    expect(questionUsage([other]).tokens.freshInput.known).toBe(99);

    let priced = 0;
    const options = {
      rateCardFor: () => {
        priced++;
        return RATE_CARD;
      },
    };
    const refused = questionUsage([crossed], options);
    expect({
      calls: refused.calls.map((call) => call.key),
      input: refused.tokens.freshInput,
      usd: refused.usd,
      priced,
    }).toEqual({
      calls: [],
      input: { known: null, incomplete: 1 },
      usd: { known: null, incomplete: 1 },
      priced: 0,
    });
    const deduped = questionUsage([saved, crossed, saved.snapshot], options);
    expect(deduped.calls.map((call) => call.key)).toEqual([{ runId: own.basis.runId, epoch: 1 }]);
    expect(deduped.tokens.freshInput).toEqual({ known: 10, incomplete: 1 });
    expect(deduped.unavailable).toBe(1);
    expect(priced).toBe(1);
  });

  it.each([1, 2])('withholds isolated native bundle %s before pricing', async (epoch) => {
    const saved = await captureTwoCalls();
    const call = epochAt(saved.snapshot, epoch)!;
    const partial = JSON.parse(
      JSON.stringify({
        ...saved,
        snapshot: { runId: saved.snapshot.runId, commitLog: [call.log[call.callIdx]] },
      }),
    );
    expect(epochAt(partial.snapshot, 1)?.callRuntimeStageId).toBe(call.callRuntimeStageId);
    expect(receiptAt(partial.snapshot, 1)?.basis.epoch).toBe(epoch);
    let priced = 0;
    const result = questionUsage([partial], {
      rateCardFor: () => {
        priced++;
        return RATE_CARD;
      },
    });
    expect({
      calls: result.calls.map((call) => call.key),
      input: result.tokens.freshInput,
      usd: result.usd,
      priced,
    }).toEqual({
      calls: [],
      input: { known: null, incomplete: 1 },
      usd: { known: null, incomplete: 1 },
      priced: 0,
    });
  });

  it.each([
    ['response-only', null, null, 1],
    ['fresh-partial', null, 5, 1],
    ['fresh-with-zero', 7, 5, 0],
    ['inclusive', 5, null, 0],
    ['provisional', 7, 5, 1],
  ] as const)(
    'reports each usage subtotal independently for %s',
    async (mode, total, fresh, totalMissing) => {
      const provider: LLMProvider = {
        name: 'fixture-usage',
        async complete(_request, hooks) {
          if (mode !== 'response-only') {
            hooks?.onUsageReported?.({
              inputBasis: mode === 'inclusive' ? 'total' : 'fresh',
              input: 5,
              output: 3,
              ...(mode !== 'inclusive' && { cacheRead: 2 }),
              ...((mode === 'fresh-with-zero' || mode === 'provisional') && { cacheWrite: 0 }),
              final: mode !== 'provisional',
            });
          }
          return {
            content: 'done',
            toolCalls: [],
            stopReason: 'end_turn',
            usage: { input: 500, output: 300, cacheRead: 200, cacheWrite: 100 },
          };
        },
      };
      const { saved } = await run(provider, true, MODEL);
      const { tokens, calls } = questionUsage([saved]);
      expect(calls[0]!.attempts).toHaveLength(1);
      expect(tokens.inputTotal).toEqual({ known: total, incomplete: totalMissing });
      expect(tokens.freshInput).toEqual({
        known: fresh,
        incomplete: fresh === null || mode === 'provisional' ? 1 : 0,
      });
      expect(tokens.output.known).toBe(mode === 'response-only' ? null : 3);
      expect(tokens.cacheWrite.known).toBe(
        mode === 'fresh-with-zero' || mode === 'provisional' ? 0 : null,
      );
    },
  );

  it('leaves ordinary receipts unchanged when the opt-in is omitted', async () => {
    const provider = gateway(async () => gatewayResponse());
    const { before, saved } = await run({ ...provider, stream: undefined }, false);
    expect(receiptAt(before, 1)?.usage).toBeUndefined();
    expect(questionUsage([saved])).toMatchObject({
      calls: [],
      unavailable: 1,
      tokens: { output: { known: null, incomplete: 1 } },
    });
  });
});
