import { afterEach, describe, expect, it, vi } from 'vitest';
import { Agent, defineTool, type TurnResourceCatalog } from '../../../src/index.js';
import { bedrock, withTurnCatalogCompletionPolicy } from '../../../src/doors/providers.js';
import type { BedrockConverseCommand } from '../../../src/adapters/llm/BedrockProvider/types.js';
import type { LLMProvider, LLMRequest } from '../../../src/provider-contract/types.js';

const taps = vi.hoisted(() => ({
  observations: [] as { kind: string; request: LLMRequest }[],
  beforeNative: undefined as (() => void) | undefined,
}));
vi.mock('../../../src/provider-contract/requestObserver.js', async (original) => {
  const tools = await original<
    typeof import('../../../src/provider-contract/requestObserver.js')
  >();
  return {
    ...tools,
    requestAttempt(hooks, request) {
      const watched = tools.observeRequestAttempts(
        {
          ...hooks,
          onReplayPrepared(prepared) {
            taps.observations.push({ kind: 'public-prepared', request: prepared.request });
            hooks?.onReplayPrepared?.(prepared);
            taps.beforeNative?.();
          },
        },
        (event) => {
          if ('request' in event)
            taps.observations.push({ kind: event.kind, request: event.request });
        },
      );
      return tools.requestAttempt(watched, request);
    },
  } satisfies typeof tools;
});
afterEach(() => {
  taps.observations.length = 0;
  taps.beforeNative = undefined;
});

const model = 'anthropic.claude-sonnet-4-5-20250929-v1:0';
const identity = { conversationId: 'demo', tenant: 'acme', principal: 'reader' };
const sentinel = 'local-catalog-研';
const reminder =
  '2 tool dispatches remain. Reserve them for the requested result; avoid unnecessary state changes. Reuse current findings when available.';
function guide(
  options: {
    limit?: number;
    cached?: boolean;
    propose?: boolean;
    pending?: boolean;
    cancelled?: boolean;
    oversizedArgs?: boolean;
    toolCalls?: number;
    messageCachePoint?: boolean;
    fourPending?: boolean;
    refs?: string[];
    after?: (controller: AbortController) => void | Promise<void>;
    existingGuide?: boolean;
  } = {},
) {
  const sent: BedrockConverseCommand[] = [];
  const attempts: { id: string; state: string }[] = options.pending
    ? [{ id: 'earlier', state: 'proposed' }]
    : [];
  if (options.fourPending) {
    for (let i = 0; i < 4; i++) attempts.push({ id: 'held-' + i, state: 'proposed' });
  }
  let latch: string | undefined;
  let live = true;
  const controller = new AbortController();
  if (options.cancelled) controller.abort();
  const summaries: unknown[] = [];
  class Command {
    constructor(readonly input: BedrockConverseCommand) {
      if (options.messageCachePoint)
        input.messages[0].content.push({ cachePoint: { type: 'default' } });
    }
  }
  const native = bedrock({
    _commands: { Converse: Command, ConverseStream: Command },
    _client: {
      async send(command) {
        const input = (command as Command).input;
        sent.push(structuredClone(input));
        const proposes = options.propose && sent.length === 1;
        const content = proposes
          ? [
              {
                toolUse: {
                  toolUseId: 'p',
                  name: 'metrics_act',
                  input: { id: options.oversizedArgs ? 'x'.repeat(200) : 'dashboard' },
                },
              },
            ]
          : [{ text: 'done' }];
        return {
          output: { message: { content } },
          stopReason: proposes ? 'tool_use' : 'end_turn',
          usage: { inputTokens: 1, outputTokens: 1 },
        };
      },
    },
  });
  const port: TurnResourceCatalog = {
    async capture(turn) {
      return {
        asOf: turn.startedAt,
        ref: turn.runId,
        generation: '1',
        status: 'complete',
        rows: (options.refs ?? [sentinel, 'local-west']).map((ref) => ({ kind: 'dashboard', ref })),
      };
    },
    async reopen() {
      return undefined;
    },
    canRead() {
      return false;
    },
    canRecover() {
      return false;
    },
    canServe() {
      return live;
    },
  };
  const policy = {
    prepare(summary: unknown) {
      summaries.push(summary);
      if (attempts.some((a) => a.state === 'proposed')) latch = 'guide_refused';
      const toolCalls = options.toolCalls ?? 5;
      return {
        maxRequestBytes: options.limit ?? 10000,
        signal: controller.signal,
        ...(toolCalls >= 8 - 3 && { reminder }),
      };
    },
    afterComplete(response: { toolCalls: readonly { id: string; name: string; args: unknown }[] }) {
      const proposed = response.toolCalls.filter((c) => c.name === 'metrics_act');
      if (attempts.length + proposed.length > 4) throw new Error('proposal count');
      for (const c of proposed) {
        if (Buffer.byteLength(JSON.stringify(c.args)) > 96) throw new Error('proposal bytes');
        attempts.push({ id: c.id, state: 'proposed' });
      }
      return options.after?.(controller);
    },
  };
  // Mirror the original complete-only Guide at its actual delegation boundary.
  const existing: LLMProvider = {
    carriesToolResultStatus: native.carriesToolResultStatus,
    name: native.name,
    async complete(request, hooks) {
      const decision = policy.prepare({
        model: request.model,
        messageCount: request.messages.length,
      });
      const actual = {
        ...request,
        ...(decision.reminder && { systemPrompt: request.systemPrompt + '\n' + decision.reminder }),
        signal: decision.signal,
      };
      if (
        Buffer.byteLength(JSON.stringify({ ...actual, signal: undefined })) >
        decision.maxRequestBytes
      )
        throw new Error('request bytes');
      hooks?.onReplayPrepared?.({
        provider: native.name,
        model: actual.model,
        request: actual,
        omissions: [],
      });
      const response = await native.complete(actual, hooks);
      policy.afterComplete(response);
      return response;
    },
  };
  const wrapped = options.existingGuide
    ? existing
    : withTurnCatalogCompletionPolicy(native, policy);
  const service = vi.fn(() => 'ok');
  const calls = vi.fn(() => {
    if (latch) throw new Error(latch);
    const a = attempts.find((a) => a.id === 'p');
    if (!a) throw new Error('no proposal');
    a.state = 'applied';
    return service();
  });
  const builder = Agent.create({
    provider: wrapped,
    model,
    ...(!options.existingGuide && { turnResourceCatalog: port }),
    ...(options.cached ? {} : { caching: 'off' as const }),
  })
    .system('Metrics Guide', options.cached ? { cache: 'always' } : undefined)
    .tool(
      defineTool({
        name: 'metrics_act',
        description: 'Apply a dashboard choice',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
        execute: calls,
      }),
    );
  if (options.after)
    builder.reliability({
      postDecide: [
        { when: (c) => c.error !== undefined && c.attempt < 2, then: 'retry', kind: 'retry-once' },
      ],
    });
  const agent = builder.build();
  return {
    agent,
    native,
    wrapped,
    summaries,
    sent,
    calls,
    service,
    attempts,
    get latch() {
      return latch;
    },
    revoke() {
      live = false;
    },
  };
}
const run = (f: ReturnType<typeof guide>) => f.agent.run({ message: 'inspect', identity });

describe('complete-only catalog policy for a native Bedrock dashboard', () => {
  it('applies the reminder and accounts for the successful, authorized service proposal', async () => {
    const f = guide({ propose: true });
    expect(await run(f)).toBe('done');
    expect(f.latch).toBeUndefined();
    expect(f.sent).toHaveLength(2);
    expect(f.calls).toHaveBeenCalledTimes(1);
    expect(f.service).toHaveBeenCalledTimes(1);
    expect(f.attempts).toEqual([{ id: 'p', state: 'applied' }]);
    expect(f.sent[0].system).toEqual([{ text: 'Metrics Guide\n' + reminder }]);
    expect(f.sent[0].messages.at(-1)?.content).toEqual([
      { text: expect.stringContaining(sentinel) },
    ]);
    expect(JSON.stringify(f.sent[0].messages.at(-1))).toContain('local-west');
    expect(taps.observations.map((o) => o.kind)).toEqual([
      'start',
      'public-prepared',
      'prepare',
      'settle',
      'start',
      'public-prepared',
      'prepare',
      'settle',
    ]);
    expect(JSON.stringify(taps.observations)).not.toContain(sentinel);
    expect(JSON.stringify(f.summaries)).not.toContain(sentinel);
    const saved = f.agent.checkpoint()!;
    const next = guide({ toolCalls: 4, refs: ['local-west'] });
    await next.agent.run({ message: 'again', continueFrom: saved });
    expect(next.sent[0].system).toEqual([{ text: 'Metrics Guide' }]);
    expect(JSON.stringify(next.sent[0].messages.at(-1))).toContain('local-west');
    expect(JSON.stringify(next.sent[0].messages.at(-1))).not.toContain(sentinel);
  });
  it('latches a pending proposal, still delegates the completion and withholds the service action', async () => {
    const f = guide({ pending: true, propose: true });
    await run(f);
    expect(f.latch).toBe('guide_refused');
    expect(f.sent).toHaveLength(2);
    expect(f.attempts).toEqual([
      { id: 'earlier', state: 'proposed' },
      { id: 'p', state: 'proposed' },
    ]);
    expect(f.service).not.toHaveBeenCalled();
  });
  it('matches the existing Guide delegation, latch, proposal accounting and service effects', async () => {
    for (const pending of [false, true]) {
      const baseline = guide({ existingGuide: true, propose: true, pending });
      const candidate = guide({ propose: true, pending });
      expect(await run(candidate)).toBe(await run(baseline));
      expect(candidate.latch).toBe(baseline.latch);
      expect(candidate.attempts).toEqual(baseline.attempts);
      expect(candidate.service.mock.calls).toEqual(baseline.service.mock.calls);
      expect(
        candidate.sent.map((input) => ({ ...input, messages: input.messages.slice(0, -1) })),
      ).toEqual(baseline.sent);
    }
  });
  it('requires an enrolled turn before calling a policy-bound provider', async () => {
    const f = guide();
    await expect(Agent.create({ provider: f.wrapped, model }).build().run('read')).rejects.toThrow(
      /requires an enrolled/,
    );
    expect(f.sent).toHaveLength(0);
  });
  it('measures the actual UTF-8 Guide envelope at both sides of its limit', async () => {
    const f = guide();
    await run(f);
    const logical = taps.observations.find((x) => x.kind === 'public-prepared')!.request;
    const last = f.sent[0].messages.at(-1)!.content[0] as { text: string };
    const cap = Buffer.byteLength(
      JSON.stringify({
        ...logical,
        messages: [...logical.messages, { role: 'user', content: last.text }],
        signal: undefined,
      }),
    );
    for (const delta of [-1, 0, 1]) {
      const twin = guide({ limit: cap + delta });
      if (delta < 0) {
        await expect(run(twin)).rejects.toThrow(/byte limit/);
        expect(twin.sent).toHaveLength(0);
      } else {
        expect(await run(twin)).toBe('done');
        expect(twin.sent).toHaveLength(1);
      }
    }
  });
  it('refuses a marked reminder or cancellation before an SDK send', async () => {
    const cached = guide({ cached: true });
    await expect(run(cached)).rejects.toThrow(/cache points/);
    expect(cached.sent).toHaveLength(0);
    const later = guide({ messageCachePoint: true });
    await expect(run(later)).rejects.toThrow(/cache points/);
    expect(later.sent).toHaveLength(0);
    const aborted = guide({ cancelled: true });
    await expect(run(aborted)).rejects.toThrow();
    expect(aborted.sent).toHaveLength(0);
  });
  it('rechecks grant and original callable after the prepared observer', async () => {
    const retired = guide();
    taps.beforeNative = () => retired.revoke();
    await expect(run(retired)).rejects.toThrow(/withheld/);
    expect(retired.sent).toHaveLength(0);
    const swapped = guide();
    const replacement = vi.fn();
    taps.beforeNative = () => {
      swapped.native.complete = replacement;
    };
    await expect(run(swapped)).rejects.toThrow(/leaf changed/);
    expect(replacement).not.toHaveBeenCalled();
    expect(swapped.sent).toHaveLength(0);
  });
  it('awaits accounting before dispatch and checks cancellation after its settlement', async () => {
    for (const outcome of ['refuse', 'cancel', 'allow'] as const) {
      let entered!: () => void;
      let release!: () => void;
      const pending = new Promise<void>((r) => {
        entered = r;
      });
      const settle = new Promise<void>((r) => {
        release = r;
      });
      const f = guide({
        propose: true,
        after: async (signal) => {
          entered();
          await settle;
          if (outcome === 'refuse') throw new Error('late accounting refusal');
          if (outcome === 'cancel') signal.abort();
        },
      });
      const answer = run(f);
      await pending;
      expect(f.sent).toHaveLength(1);
      expect(f.service).not.toHaveBeenCalled();
      release();
      if (outcome === 'allow') {
        expect(await answer).toBe('done');
        expect(f.service).toHaveBeenCalledTimes(1);
      } else {
        await expect(answer).rejects.toThrow();
        expect(f.sent).toHaveLength(1);
        expect(f.service).not.toHaveBeenCalled();
      }
    }
  });
  it('rejects oversize proposed arguments after one completion and before service effects', async () => {
    const f = guide({ propose: true, oversizedArgs: true });
    await expect(run(f)).rejects.toThrow(/proposal bytes/);
    expect(f.sent).toHaveLength(1);
    expect(f.calls).not.toHaveBeenCalled();
    expect(f.attempts).toHaveLength(0);
    const full = guide({ fourPending: true, propose: true });
    await expect(run(full)).rejects.toThrow(/proposal count/);
    expect(full.sent).toHaveLength(1);
    expect(full.calls).not.toHaveBeenCalled();
    expect(full.attempts).toHaveLength(4);
  });
});
