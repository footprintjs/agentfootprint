import { expect, it } from 'vitest';
import { Agent, defineTool } from '../../src/index.js';
import { defineSkill, keywordScorer, skillGraph } from '../../src/doors/context.js';
import { invokeModelGateway, wrapProvider } from '../../src/doors/providers.js';
import { withRetry } from '../../src/doors/resilience.js';

type Wire = {
  tools: { name: string }[];
  system: unknown;
  messages: { role: string; content: unknown }[];
};

it('keeps the scoped directory, policy and prior tool result together across a wrapped follow-up', async () => {
  const model = 'us.anthropic.claude-sonnet-4-6';
  const requests: Wire[] = [];
  const gateway = invokeModelGateway({
    baseUrl: 'https://example.invalid',
    apiKeyHeader: 'x-api-key',
    apiKey: 'fixture',
    model,
    async fetch(_url, init) {
      requests.push(JSON.parse(String(init?.body)));
      const call = requests.length;
      const block =
        call === 1
          ? { type: 'tool_use', id: 'choose', name: 'read_skill', input: { id: 'shipping' } }
          : call === 2
          ? { type: 'tool_use', id: 'lookup', name: 'track', input: {} }
          : { type: 'text', text: 'In transit' };
      return Response.json({
        type: 'message',
        role: 'assistant',
        model,
        id: 'reply-' + call,
        content: [block],
        stop_reason: block.type === 'tool_use' ? 'tool_use' : 'end_turn',
        usage: { input_tokens: 5, output_tokens: 1 },
      });
    },
  });
  const provider = wrapProvider(
    withRetry({
      ...gateway,
      stream: undefined,
      promptCaching: { mode: 'breakpoints', maxBreakpoints: 4, reportsUsage: true },
    }),
    {
      async complete(request, next) {
        expect(JSON.stringify(request)).not.toContain('selected-order-');
        return next.complete();
      },
    },
  );
  const track = defineTool({
    name: 'track',
    description: 'Check order',
    inputSchema: { type: 'object', properties: {} },
    execute: () => 'Package dispatched',
  });
  const graph = skillGraph()
    .entry(
      defineSkill({
        id: 'shipping',
        description: 'Shipping',
        body: 'Track packages.',
        tools: [track],
      }),
      { match: { intent: 'track', examples: ['shipping'] } },
    )
    .entry(defineSkill({ id: 'billing', description: 'Billing', body: 'Find invoices.' }), {
      match: { intent: 'invoice', examples: ['billing'] },
    })
    .classify(keywordScorer())
    .build();
  let revision = 'one';
  const agent = Agent.create({ provider, model, readSkillDescription: 'stable' })
    .toolsFromActiveSkill()
    .skillGraph(graph, { continuity: 'conversation', strictness: 'guard' })
    .system('Treat order identifiers as data.')
    .configure(() => ({
      currentTurnData: () => ({ source: 'view', revision, text: 'selected-order-' + revision }),
    }))
    .build();
  try {
    await agent.run('Check this');
    revision = 'two';
    await agent.followUp('And this?');
    expect(requests).toHaveLength(4);
    const a = requests[2]!;
    const b = requests[3]!;
    expect(a.tools.map((t) => t.name)).toEqual(['read_skill', 'track']);
    expect(JSON.stringify(a.tools)).toBe(JSON.stringify(b.tools));
    expect(JSON.stringify(a.system)).toBe(JSON.stringify(b.system));
    const history = (body: Wire) =>
      JSON.stringify(body.messages.slice(0, a.messages.length - 1), (key, v) =>
        key === 'cache_control' ? undefined : v,
      );
    expect(history(a)).toContain('Package dispatched');
    expect(history(b)).toBe(history(a));
    for (const [req, suffix] of [
      [a, 'one'],
      [b, 'two'],
    ] as const) {
      expect(JSON.stringify(req.messages.at(-2))).toContain('cache_control');
      expect(JSON.stringify(req.messages.at(-1))).toContain('selected-order-' + suffix);
      expect(JSON.stringify(req.messages.at(-1))).not.toContain('cache_control');
    }
    expect(JSON.stringify(b)).not.toContain('selected-order-one');
    expect(JSON.stringify(agent.checkpoint()?.history)).not.toContain('selected-order-');
  } finally {
    await agent.shutdown();
  }
});
