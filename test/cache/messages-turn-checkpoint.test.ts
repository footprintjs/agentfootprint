import { flowChart, type TypedScope } from 'footprintjs';
import { describe, expect, it } from 'vitest';
import type { LLMCallHooks, LLMRequest } from '../../src/provider-contract/types.js';
import type { MemoryDefinition } from '../../src/memory/index.js';
import { Agent, defineTool } from '../../src/index.js';
import { anthropic, invokeModelGateway } from '../../src/doors/providers.js';
import { withRetry, withCircuitBreaker } from '../../src/doors/resilience.js';
import { cacheStrategyFor } from '../../src/cache/index.js';
import { receiptAt } from '../../src/time-travel/servedView.js';

const model = 'claude-sonnet-4-6';
const stable = 'Stable 🌍.';
const memory = 'Reference 🧭.';
const short = { type: 'ephemeral' };
const long = { ...short, ttl: '1h' };
const mounted = {
  id: 'reference',
  type: 'episodic' as const,
  timing: 'turn-start' as const,
  read: flowChart(
    'Reference',
    (s: TypedScope<{ formatted: { role: string; content: string }[] }>) => {
      s.formatted = [{ role: 'system', content: memory }];
    },
    'reference',
  ).build() as unknown as MemoryDefinition['read'],
};

const reply = {
  id: 'test',
  model,
  role: 'assistant',
  content: [{ type: 'text', text: 'done' }],
  usage: { input_tokens: 1, output_tokens: 1 },
  stop_reason: 'end_turn',
} as const;
const events = [
  { type: 'message_start', message: { ...reply, content: [] } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'done' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
  { type: 'message_stop' },
];
type Route = 'invoke' | 'invoke-with-response-stream' | 'sdk';
type Block = { text?: string; cache_control?: { type: string; ttl?: string } };
type Body = { system: Block[]; tools: Block[]; messages: { content: Block[] }[] };

function transport(route: Route, bodies: Body[], target = { model }) {
  if (route === 'sdk')
    return anthropic({
      _client: {
        messages: {
          async create(params) {
            bodies.push(JSON.parse(JSON.stringify(params)));
            return { ...reply, content: [...reply.content] };
          },
          stream() {
            throw Error('unexpected stream');
          },
        },
      },
    });
  return invokeModelGateway({
    get model() {
      return target.model;
    },
    baseUrl: 'https://gateway.invalid',
    apiKeyHeader: 'api-key',
    apiKey: 'fixture',
    fetch: async (url, init) => {
      expect(String(url)).toBe('https://gateway.invalid/model/' + target.model + '/' + route);
      bodies.push(JSON.parse(String(init?.body)));
      return route === 'invoke'
        ? Response.json(reply)
        : new Response(events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''), {
            headers: { 'content-type': 'text/event-stream' },
          });
    },
  });
}

async function capture(
  route: Route,
  {
    longTtl = true,
    requestHour = true,
    afterMemory = 'reference',
    maxBreakpoints = 4,
    suffix = 'Turn one.',
    override = false,
    declared = true,
    alias = false,
    retry = false,
    reroute = '' as '' | 'recipient' | 'model' | 'asked',
  } = {},
) {
  const bodies: Body[] = [];
  const target = { model };
  const raw = transport(route, bodies, target);
  const recipient = reroute === 'recipient' ? transport(route, bodies) : raw;
  function outgoing(request: LLMRequest) {
    if (reroute === 'model') target.model = 'other';
    return reroute === 'asked' ? { ...request, model } : request;
  }
  const declaredProvider = {
    ...raw,
    complete(request: LLMRequest, hooks?: LLMCallHooks) {
      return recipient.complete(outgoing(request), hooks);
    },
    stream:
      route === 'invoke-with-response-stream'
        ? (request: LLMRequest, hooks?: LLMCallHooks) => recipient.stream!(outgoing(request), hooks)
        : undefined,
    promptCaching: {
      mode: 'breakpoints' as const,
      reportsUsage: true,
      maxBreakpoints,
      ...(declared && { turnLayout: { longTtl } }),
    },
  };
  const provider = retry ? withRetry(withCircuitBreaker(declaredProvider)) : declaredProvider;
  const agent = Agent.create({
    provider,
    model: alias ? 'invoke-model-gateway' : model,
    ...(override && { cacheStrategy: cacheStrategyFor(provider, model) }),
  })
    .system(stable, { cache: 'always' })
    .tool(
      defineTool({
        name: 'lookup',
        description: 'Lookup',
        inputSchema: { type: 'object', properties: {} },
        execute: () => 'ok',
      }),
    )
    .memory(mounted)
    .configure(() => ({
      appendedInstructions: suffix,
      cacheLayout: { afterMemory, ...(requestHour && { stablePrefixTtl: 'long' as const }) },
    }))
    .build();
  try {
    expect(await agent.run({ message: 'question' })).toBe('done');
    expect(bodies).toHaveLength(1);
    const body = bodies[0]!;
    const actual = (['tools', 'system', 'messages'] as const).flatMap((field) => {
      const blocks = field === 'messages' ? body.messages[0]!.content : body[field];
      return blocks.flatMap((b, boundaryIndex) =>
        b.cache_control
          ? [{ field, boundaryIndex, ttl: b.cache_control.ttl === '1h' ? 'long' : 'short' }]
          : [],
      );
    });
    const recorded = receiptAt(agent.getLastSnapshot(), 1)?.cache?.markersApplied ?? [];
    if (reroute) {
      // A downstream rewrite invalidates only the named cut after planning.
      expect(recorded).toHaveLength(4);
      expect(actual).toHaveLength(3);
      return body;
    }
    expect(actual).toHaveLength(recorded.length);
    expect(actual).toEqual(expect.arrayContaining([...recorded]));
    expect(actual.length).toBeLessThanOrEqual(maxBreakpoints);
    expect(body.system.map((b) => b.text).join('')).toBe(
      [stable, memory, suffix].filter(Boolean).join('\n\n'),
    );
    return body;
  } finally {
    await agent.shutdown();
  }
}

describe.each(['invoke', 'invoke-with-response-stream', 'sdk'] as const)(
  'named memory on %s',
  (route) => {
    if (route !== 'sdk') {
      it('resolves the gateway shorthand on the same route, including retries', async () => {
        const explicit = await capture(route);
        expect(await capture(route, { alias: true })).toEqual(explicit);
        expect(await capture(route, { alias: true, retry: true })).toEqual(explicit);
        expect(await capture(route, { alias: true, longTtl: false })).toEqual(
          await capture(route, { longTtl: false }),
        );
      });
      it('drops a named cut if the recipient or configured model changes after planning', async () => {
        const stableOnly = await capture(route, { afterMemory: 'absent' });
        expect(await capture(route, { reroute: 'recipient' })).toEqual(stableOnly);
        for (const reroute of ['recipient', 'model', 'asked'] as const)
          expect(await capture(route, { alias: true, reroute })).toEqual(stableOnly);
      });
    }
    it('keeps only the existing stable points long, with a changing unmarked suffix', async () => {
      const body = await capture(route);
      expect(body.system).toEqual([
        { type: 'text', text: stable, cache_control: long },
        { type: 'text', text: '\n\n' + memory, cache_control: short },
        { type: 'text', text: '\n\nTurn one.' },
      ]);
      expect(body.tools[0]!.cache_control).toEqual(long);
      expect(body.messages[0]!.content[0]!.cache_control).toEqual(short);
      expect((await capture(route, { suffix: 'Turn two.' })).system).toEqual([
        ...body.system.slice(0, 2),
        { type: 'text', text: '\n\nTurn two.' },
      ]);
    });
    it('supports a short-only route and a cut at the very end', async () => {
      const body = await capture(route, { longTtl: false, suffix: '' });
      expect(body).toEqual(await capture(route, { requestHour: false, suffix: '' }));
      expect(body.system).toEqual([
        { type: 'text', text: stable, cache_control: short },
        { type: 'text', text: '\n\n' + memory, cache_control: short },
      ]);
      expect(JSON.stringify(body)).not.toContain('"ttl"');
    });
    it('retains the stable-only request when no named point is admitted', async () => {
      const missing = await capture(route, { afterMemory: 'absent' });
      expect(await capture(route, { maxBreakpoints: 3 })).toEqual(missing);
      expect(missing.system).toEqual([
        { type: 'text', text: stable, cache_control: long },
        { type: 'text', text: '\n\n' + memory + '\n\nTurn one.' },
      ]);
      const ordinary = await capture(route, { declared: false });
      expect(await capture(route, { override: true })).toEqual(ordinary);
      expect(ordinary.system).toEqual([
        { type: 'text', text: stable, cache_control: short },
        missing.system[1],
      ]);
    });
  },
);
