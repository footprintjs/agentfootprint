import { describe, expect, it } from 'vitest';
import { Agent, receiptAt, isSaidByPerson, type LLMMessage } from '../../src/index.js';
import { invokeModelGateway, mock } from '../../src/doors/providers.js';
import { withFallback, withRetry } from '../../src/doors/resilience.js';

const model = 'us.anthropic.claude-sonnet-4-6';
function fixture(
  flags: { retry?: boolean; revokeKey?: boolean; revokeRetry?: boolean; unknown?: boolean } = {},
) {
  const requests: { system: unknown; messages: { role: string; content: unknown }[] }[] = [];
  let allowed = true;
  let reads = 0;
  const gateway = invokeModelGateway({
    baseUrl: 'https://example.invalid',
    apiKeyHeader: 'x-api-key',
    model,
    apiKey: () => {
      if (flags.revokeKey) allowed = false;
      return 'fixture';
    },
    fetch: async (_url, init) => {
      requests.push(JSON.parse(String(init?.body)));
      if (flags.retry && requests.length === 1) {
        if (flags.revokeRetry) allowed = false;
        return new Response('busy', { status: 429 });
      }
      return Response.json({
        type: 'message',
        role: 'assistant',
        model,
        id: 'test',
        content: [{ type: 'text', text: 'ok' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 5, output_tokens: 1 },
      });
    },
  });
  const base = {
    ...gateway,
    stream: undefined,
    promptCaching: { mode: 'breakpoints' as const, maxBreakpoints: 4, reportsUsage: true },
  };
  const provider = flags.retry ? withRetry(base, { maxAttempts: 2, initialDelayMs: 1 }) : base;
  const make = () =>
    Agent.create({ provider, model: flags.unknown ? 'opaque' : model })
      .system('Stable policy.'.repeat(1200))
      .configure(({ message }) => ({
        currentTurnData: () => {
          reads++;
          return allowed
            ? { source: 'viewer', revision: 'v1', text: 'only-attached-to-' + message }
            : undefined;
        },
      }))
      .build();
  return { base, requests, make, reads: () => reads };
}
describe('current-turn data', () => {
  it('changes only the request suffix and never the saved conversation', async () => {
    const { make, requests } = fixture();
    const agent = make();
    await agent.run('first');
    const cp = JSON.parse(JSON.stringify(agent.checkpoint()));
    const next = make();
    await next.run({ message: 'second', continueFrom: cp });
    expect(requests.map((r) => r.messages.length)).toEqual([2, 4]);
    expect(isSaidByPerson(requests[0].messages[1] as LLMMessage)).toBe(false);
    expect(requests[0].system).toEqual(requests[1].system);
    expect(JSON.stringify(requests[0].messages[1])).toContain('only-attached-to-first');
    expect(JSON.stringify(requests[1])).not.toContain('only-attached-to-first');
    expect(JSON.stringify(requests[1].messages[3])).toContain('only-attached-to-second');
    expect(JSON.stringify(requests[1].messages[3])).not.toContain('cache_control');
    expect(JSON.stringify(requests[1].messages[2])).toContain('cache_control');
    const receipt = receiptAt(next.getLastSnapshot()!, 1);
    expect(receipt?.messages.count).toBe(4);
    expect(receipt?.messages.requestOnly.map((x) => x.reason)).toEqual(['current-turn-data']);
    expect(
      JSON.stringify([agent.getLastSnapshot(), cp, next.getLastSnapshot(), next.checkpoint()]),
    ).not.toContain('only-attached-to-');
  });
  it('refuses unqualified routes before reading host data', async () => {
    const { make, reads, requests } = fixture({ unknown: true });
    await expect(make().run('first')).rejects.toThrow(/current.turn data/i);
    expect(reads()).toBe(0);
    expect(requests).toHaveLength(0);
    const other = Agent.create({ provider: mock({ reply: 'ok' }), model })
      .configure(() => ({ currentTurnData: () => undefined }))
      .build();
    await expect(other.run('start')).rejects.toThrow(/current.turn data/i);
  });
  it('checks again after waiting for the key', async () => {
    const { make, requests } = fixture({ revokeKey: true });
    await expect(make().run('first')).rejects.toThrow(/current.turn data/i);
    expect(requests).toHaveLength(0);
  });
  it('holds identical data through a retry and stops a revoked retry', async () => {
    const good = fixture({ retry: true });
    await good.make().run('first');
    expect(good.requests).toHaveLength(2);
    expect(good.requests[0]).toEqual(good.requests[1]);
    const denied = fixture({ retry: true, revokeRetry: true });
    await expect(denied.make().run('first')).rejects.toThrow(/current.turn data/i);
    expect(denied.requests).toHaveLength(1);
  });
});

const sample = { source: 'viewer', revision: 'v1', text: 'private-view-for-a-turn' };
describe('current-turn authorization boundary', () => {
  it('rejects fallback and unrecognized wrapper transports before requesting data', async () => {
    const { base, requests } = fixture();
    let reads = 0;
    for (const provider of [
      withFallback(base, base),
      { ...base, complete: base.complete.bind(base) },
    ]) {
      const agent = Agent.create({ provider, model })
        .configure(() => ({
          currentTurnData: () => {
            reads++;
            return sample;
          },
        }))
        .build();
      await expect(agent.run('go')).rejects.toThrow(/current.turn data/i);
    }
    expect(reads).toBe(0);
    expect(requests).toHaveLength(0);
  });

  it.each(['changed', 'revoked', 'thrown'])('never retries a %s authorization', async (failure) => {
    const { base, requests } = fixture();
    const provider = withRetry(base, {
      maxAttempts: 2,
      initialDelayMs: 1,
      shouldRetry: () => true,
    });
    let reads = 0;
    const agent = Agent.create({ provider, model })
      .configure(() => ({
        currentTurnData: () => {
          if (++reads !== 2) return sample;
          if (failure === 'thrown') throw new Error(sample.text);
          return failure === 'changed' ? { ...sample, revision: 'v2' } : undefined;
        },
      }))
      .build();
    await expect(agent.run('go')).rejects.toThrow(/current.turn data/i);
    expect(reads).toBe(2);
    expect(requests).toHaveLength(0);
    expect(JSON.stringify(agent.getLastSnapshot())).not.toContain(sample.text);
  });

  it('captures the config reader once and withholds a failing getter', async () => {
    const { base, requests } = fixture();
    let accesses = 0;
    const agent = Agent.create({ provider: base, model })
      .configure(() => ({
        get currentTurnData() {
          return ++accesses === 1 ? () => sample : undefined;
        },
      }))
      .build();
    await agent.run('go');
    expect(accesses).toBe(1);
    expect(JSON.stringify(requests[0].messages.at(-1))).toContain(sample.text);
    const broken = Agent.create({ provider: base, model })
      .configure(() => ({
        get currentTurnData(): never {
          throw new Error(sample.text);
        },
      }))
      .build();
    await expect(broken.run('go')).rejects.toThrow(/current.turn data/i);
    expect(requests).toHaveLength(1);
    expect(JSON.stringify(broken.getLastSnapshot())).not.toContain(sample.text);
    const cp = JSON.parse(JSON.stringify(broken.checkpoint()));
    const fresh = Agent.create({ provider: base, model }).build();
    await expect(fresh.resumeOnError(cp)).rejects.toThrow(/current turn data expired/i);
    expect(requests).toHaveLength(1);
  });

  it.each(['invalid reader', 'later setting'])(
    'keeps the replay restriction on a failed seed with %s',
    async (error) => {
      const { base, requests } = fixture();
      const broken = Agent.create({ provider: base, model })
        .configure(() =>
          error === 'invalid reader'
            ? { currentTurnData: 0 as never }
            : {
                currentTurnData: () => sample,
                get model(): never {
                  throw new Error('unavailable');
                },
              },
        )
        .build();
      await expect(broken.run('go')).rejects.toThrow();
      const cp = JSON.parse(JSON.stringify(broken.checkpoint()));
      const fresh = Agent.create({ provider: base, model }).build();
      await expect(fresh.resumeOnError(cp)).rejects.toThrow(/current turn data expired/i);
      expect(requests).toHaveLength(0);
    },
  );

  it('does not send if the last authorization read cancels the call', async () => {
    const { base, requests } = fixture();
    const c = new AbortController();
    let accesses = 0;
    const agent = Agent.create({ provider: base, model })
      .configure(() => ({
        currentTurnData: () => {
          if (++accesses === 2) c.abort();
          return sample;
        },
      }))
      .build();
    await expect(agent.run('go', { signal: c.signal })).rejects.toThrow();
    expect(accesses).toBe(2);
    expect(requests).toHaveLength(0);
  });

  it('counts UTF-8 bytes at the limit', async () => {
    const { base, requests } = fixture();
    const ask = (text: string) =>
      Agent.create({ provider: base, model })
        .configure(() => ({ currentTurnData: () => ({ ...sample, text }) }))
        .build()
        .run('go');
    const exact = '😀'.repeat(2048);
    await ask(exact);
    await expect(ask(exact + 'x')).rejects.toThrow(/current.turn data/i);
    expect(requests).toHaveLength(1);
  });

  it.each(['network', 'http', 'stream', 'overflow'])(
    'withholds an echoed frame in %s errors and retry hooks',
    async (kind) => {
      const retries: unknown[] = [];
      let sent = 0;
      const gateway = invokeModelGateway({
        baseUrl: 'https://example.invalid',
        apiKeyHeader: 'x-api-key',
        apiKey: 'fixture',
        model,
        fetch: async (_url, init) => {
          sent++;
          const echo = JSON.parse(String(init?.body)).messages.at(-1).content;
          if (kind === 'network') throw new Error(echo);
          if (kind === 'stream')
            return new Response(
              'data: ' +
                JSON.stringify({ type: 'error', error: { type: 'api_error', message: echo } }) +
                '\n\n',
              { headers: { 'content-type': 'text/event-stream' } },
            );
          if (kind === 'overflow')
            return new Response('prompt is too long: 250000 tokens > 200000 maximum ' + echo, {
              status: 400,
            });
          return new Response(echo, { status: 503, headers: { 'retry-after': '2' } });
        },
      });
      const provider = withRetry(kind === 'stream' ? gateway : { ...gateway, stream: undefined }, {
        maxAttempts: 2,
        initialDelayMs: 1,
        maxDelayMs: 1,
        onRetry: (err) => {
          retries.push(err);
        },
      });
      const agent = Agent.create({ provider, model })
        .configure(() => ({ currentTurnData: () => sample }))
        .build();
      const failure = await agent.run('go').then(
        () => {
          throw new Error('expected failure');
        },
        (error: unknown) => error,
      );
      expect(
        [
          String(failure),
          ...retries.map(String),
          JSON.stringify([failure, retries, agent.getLastSnapshot()]),
        ].join(' '),
      ).not.toContain(sample.text);
      if (kind === 'network' || kind === 'http') {
        expect(sent).toBe(2);
        expect(retries).toHaveLength(1);
        expect(retries[0]).toMatchObject(
          kind === 'network'
            ? { reason: 'network', retryable: true }
            : { status: 503, retryAfterMs: 2000, retryable: true },
        );
      } else {
        expect(sent).toBe(1);
        if (kind === 'overflow')
          expect(failure).toMatchObject({ name: 'ContextWindowExceededError', status: 400 });
      }
    },
  );
});
