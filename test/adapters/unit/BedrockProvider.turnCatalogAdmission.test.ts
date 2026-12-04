import { describe, expect, it, vi } from 'vitest';
import { Agent, defineTool } from '../../../src/index.js';
import { bedrock, withTurnCatalogCompletionPolicy } from '../../../src/doors/providers.js';
import { withCircuitBreaker, withFallback, withRetry } from '../../../src/doors/resilience.js';
import type { BedrockConverseCommand } from '../../../src/adapters/llm/BedrockProvider/types.js';
import { defineSkill, skillGraph } from '../../../src/injection-engine.js';
import { mock } from '../../../src/llm-providers.js';
import type { LLMProvider, LLMRequest, LLMResponse } from '../../../src/provider-contract/types.js';
import { fixture, identity, model as sonnet } from './BedrockProvider.turnCatalog.fixture.js';

const model = 'us.anthropic.claude-opus-4-8';

describe('catalog response and native command admission', () => {
  it.each([
    { result: 'done', abort: false, route: 'wrapper' },
    { result: 'done', abort: true, route: 'wrapper' },
    { result: 'tool', abort: false, route: 'wrapper' },
    { result: 'tool', abort: true, route: 'wrapper' },
    { result: 'done', abort: true, route: 'wrapper-fallback' },
    { result: 'done', abort: false, route: 'wrapper-fallback' },
    { result: 'tool', abort: true, route: 'reliability-fallback' },
    { result: 'tool', abort: false, route: 'reliability-fallback' },
    { result: 'tool', abort: true, route: 'reliability-retry' },
    { result: 'tool', abort: false, route: 'reliability-retry' },
  ] as const)(
    'only admits a $result response while the policy signal is current ($route, abort=$abort)',
    async ({ result, abort, route }) => {
      const f = fixture(undefined, 'done', false, undefined, ['error', result, 'done']);
      const controller = new AbortController();
      const cancellation = new Error('Fixture: host cancelled on recovery notice');
      const replyGuard = vi.fn();
      const recovered = vi.fn(() => {
        if (abort) controller.abort(cancellation);
      });
      const guarded = withTurnCatalogCompletionPolicy(f.provider, {
        prepare: () => ({ maxRequestBytes: 32_000, signal: controller.signal }),
        afterComplete: replyGuard,
      });
      const retry = withRetry(guarded, {
        initialDelayMs: 0,
        maxAttempts: route === 'reliability-retry' ? 1 : 2,
      });
      const fallback = vi.fn(() => ({
        content: 'local fallback',
        toolCalls: [],
        usage: { inputTokens: 0, outputTokens: 0 },
      }));
      const builder = Agent.create({
        provider:
          route === 'wrapper-fallback' ? withFallback(retry, withCircuitBreaker(guarded)) : retry,
        model,
        turnResourceCatalog: f.port,
      }).tool(
        defineTool({
          name: 'inspect',
          description: 'Inspect a local synthetic fixture.',
          execute: () => {
            executions += 1;
            return 'local sample';
          },
        }),
      );
      if (route === 'reliability-fallback') {
        builder.reliability({
          fallback,
          postDecide: [
            { when: (info) => info.error !== undefined, then: 'fallback', kind: 'fixture' },
          ],
        });
      }
      if (route === 'reliability-retry') {
        builder.reliability({
          postDecide: [
            {
              when: (info) => info.error !== undefined && info.attempt < 2,
              then: 'retry',
              kind: 'fixture',
            },
          ],
        });
      }
      const agent = builder.build();
      let executions = 0;
      const llmEnd = vi.fn();
      agent.on('agentfootprint.stream.llm_end', llmEnd);
      agent.on(
        route === 'reliability-retry'
          ? 'agentfootprint.reliability.recovered'
          : 'agentfootprint.error.recovered',
        recovered,
      );
      try {
        const outcome = await agent.run({ message: 'Read a local sample.', identity }).then(
          (value) => ({ resolved: value }),
          (error: unknown) => ({
            rejected: error instanceof Error ? error.message : String(error),
          }),
        );
        expect(recovered).toHaveBeenCalledTimes(1);
        expect(fallback).not.toHaveBeenCalled();
        expect(llmEnd).toHaveBeenCalledTimes(abort ? 0 : result === 'tool' ? 2 : 1);
        if (abort) {
          expect({
            outcome,
            executions,
            sends: f.commands.length,
            repliesInspected: replyGuard.mock.calls.length,
          }).toEqual({
            outcome: { rejected: cancellation.message },
            executions: 0,
            sends: 2,
            repliesInspected: 1,
          });
        } else {
          expect(outcome).toEqual({ resolved: 'done' });
          expect(executions).toBe(result === 'tool' ? 1 : 0);
          expect(f.commands.length).toBe(result === 'tool' ? 3 : 2);
        }
      } finally {
        await agent.shutdown();
      }
    },
  );

  it.each([false, true])(
    'carries policy cancellation through a local fallback (%s)',
    async (abort) => {
      const f = fixture(undefined, 'done', false, undefined, ['error']);
      const controller = new AbortController();
      const cancellation = new Error('Fixture: host cancelled in the fallback');
      const fallback = vi.fn(async (request: LLMRequest): Promise<LLMResponse> => {
        if (abort) {
          controller.abort(cancellation);
          expect(request.signal?.aborted).toBe(true);
          return new Promise(() => {});
        }
        expect(request.signal?.aborted).toBe(false);
        return {
          content: 'local fallback',
          toolCalls: [],
          usage: { inputTokens: 0, outputTokens: 0 },
        };
      });
      const provider = withTurnCatalogCompletionPolicy(f.provider, {
        prepare: () => ({ maxRequestBytes: 32_000, signal: controller.signal }),
      });
      const agent = Agent.create({ provider, model, turnResourceCatalog: f.port })
        .reliability({
          fallback,
          postDecide: [
            { when: (info) => info.error !== undefined, then: 'fallback', kind: 'fixture' },
          ],
        })
        .build();
      try {
        const outcome = agent.run({ message: 'Read a local sample.', identity });
        if (abort) await expect(outcome).rejects.toThrow(cancellation.message);
        else await expect(outcome).resolves.toBe('local fallback');
        expect(fallback).toHaveBeenCalledTimes(1);
        expect(f.commands).toHaveLength(1);
      } finally {
        await agent.shutdown();
      }
    },
  );

  it.each([false, true])(
    'rechecks authority after local command finalization (revoke=%s)',
    async (revoke) => {
      const f = fixture();
      let constructed = 0;
      const sentWhileCurrent: boolean[] = [];
      let current = true;
      class Converse {
        constructor(readonly input: BedrockConverseCommand) {
          const index = ++constructed;
          return new Proxy(this, {
            defineProperty(target, key, descriptor) {
              const wrote = Reflect.defineProperty(target, key, descriptor);
              if (key === 'input' && index === 2 && revoke) {
                current = false;
                f.revoke();
              }
              return wrote;
            },
          });
        }
      }
      const native = bedrock({
        _commands: { Converse, ConverseStream: Converse },
        _client: {
          async send() {
            sentWhileCurrent.push(current);
            if (sentWhileCurrent.length === 1) throw new Error('First local transport failure');
            return { output: { message: { content: [{ text: 'done' }] } }, stopReason: 'end_turn' };
          },
        },
      });
      const guarded = withTurnCatalogCompletionPolicy(native, {
        prepare: () => ({ maxRequestBytes: 32_000 }),
      });
      const agent = Agent.create({
        provider: withRetry(guarded, { initialDelayMs: 0, maxAttempts: 2 }),
        model,
        turnResourceCatalog: f.port,
      }).build();
      try {
        const outcome = await agent.run({ message: 'Read a local sample.', identity }).then(
          (value) => ({ resolved: value }),
          (error: unknown) => ({
            rejected: error instanceof Error ? error.message : String(error),
          }),
        );
        expect(constructed).toBe(2);
        if (revoke) {
          expect({ outcome, sentWhileCurrent }).toEqual({
            outcome: { rejected: expect.stringContaining('withheld') },
            sentWhileCurrent: [true],
          });
        } else {
          expect(outcome).toEqual({ resolved: 'done' });
          expect(sentWhileCurrent).toEqual([true, true]);
        }
      } finally {
        await agent.shutdown();
      }
    },
  );
});

const profile = 'us.' + sonnet;
function builder(f: ReturnType<typeof fixture>, provider: LLMProvider, requested: string) {
  return Agent.create({ provider, model: requested, turnResourceCatalog: f.port });
}
function onlyRoutingDecider() {
  const a = defineSkill({ id: 'route-a', description: 'route a', body: 'route a' });
  const b = defineSkill({ id: 'route-b', description: 'route b', body: 'route b' });
  return {
    graph: skillGraph()
      .entry(a, { match: { intent: 'a', examples: ['route to a'] } })
      .entry(b, { match: { intent: 'b', examples: ['route to b'] } })
      .route(a, b)
      .classify({
        name: 'pick-a',
        floor: 0,
        categorical: true,
        score: async (_input, candidates) =>
          candidates.map(({ id }) => ({ id, score: id === 'route-a' ? 1 : 0 })),
      })
      .build(),
    options: { decider: { provider: mock({ reply: 'unused decider' }), model: 'route' } },
  };
}

it.each(['unsupported model', 'distinct fallback'] as const)(
  'refuses known incompatible %s at construction with only a routing decider',
  (kind) => {
    const f = fixture();
    const other = fixture();
    const provider =
      kind === 'unsupported model'
        ? withRetry(f.provider)
        : withFallback(f.provider, other.provider);
    const requested = kind === 'unsupported model' ? 'unsupported-model' : profile;
    expect(() => builder(f, provider, requested).build()).toThrow(/qualified/);
    expect(f.port.capture).toHaveBeenCalledTimes(0);
    const { graph, options } = onlyRoutingDecider();
    expect(() => builder(f, provider, requested).skillGraph(graph, options).build()).toThrow(
      /qualified/,
    );
    expect(f.port.capture).not.toHaveBeenCalled();
    expect(f.commands).toHaveLength(0);
    expect(other.commands).toHaveLength(0);
  },
);

it('a known supported native model with the same decider builds and sends with the native recipient', async () => {
  const f = fixture();
  const { graph, options } = onlyRoutingDecider();
  const agent = builder(f, withRetry(f.provider), profile).skillGraph(graph, options).build();
  try {
    await expect(agent.run({ message: 'read', identity })).resolves.toBe('done');
    expect(f.port.capture).toHaveBeenCalledTimes(1);
    expect(f.commands.map(({ name }) => name)).toEqual(['ConverseStream', 'Converse']);
    expect(f.commands.every(({ body }) => body.modelId === profile)).toBe(true);
  } finally {
    await agent.shutdown();
  }
});
