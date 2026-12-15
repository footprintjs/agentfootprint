import { describe, expect, it } from 'vitest';
import { Agent, defineTool, type LLMProvider, type LLMRequest } from '../../src/index.js';
import {
  decideSkill,
  defineMenuHint,
  defineSkill,
  keywordScorer,
  skillGraph,
} from '../../src/doors/context.js';

const skill = (id: string) =>
  defineSkill({
    id,
    description: `Guide to ${id} requests.`,
    body: `${id} instructions.`,
    tools: [
      defineTool({
        name: `${id}_lookup`,
        description: `Find a ${id} record.`,
        inputSchema: { type: 'object', properties: {} },
        execute: () => 'found',
      }),
    ],
  });

const capture = (
  picks: (string | undefined)[],
  opts: Partial<Parameters<typeof Agent.create>[0]> = {},
) => {
  const requests: LLMRequest[] = [];
  const provider: LLMProvider = {
    name: 'scripted',
    promptCaching: { mode: 'breakpoints', maxBreakpoints: 4, reportsUsage: true },
    async complete(request) {
      const id = picks[requests.length];
      requests.push(request);
      return {
        content: id ? '' : 'done',
        stopReason: id ? 'tool_use' : 'stop',
        toolCalls: id ? [{ id: 'call-' + requests.length, name: 'read_skill', args: { id } }] : [],
        usage: { input: 100, output: 10 },
      };
    },
  };
  const builder = Agent.create({ provider, model: 'test', readSkillDescription: 'stable', ...opts })
    .system('Help with orders.')
    .toolsFromActiveSkill();
  return { requests, builder };
};

const graph = (withRouteTarget = false) => {
  const billing = skill('billing');
  const entries = skillGraph()
    .entry(billing, { match: { intent: 'refund', examples: ['refund order'] } })
    .entry(skill('shipping'), { match: { intent: 'parcel', examples: ['parcel order'] } });
  if (withRouteTarget) entries.route(billing, skill('support'));
  return entries.classify(keywordScorer()).build();
};
const read = (request: LLMRequest) => request.tools?.find((t) => t.name === 'read_skill');
const names = (request: LLMRequest) => request.tools?.map((t) => t.name);
const markers = (request: LLMRequest) =>
  request.cacheMarkers?.filter((m) => m.field === 'tools' || m.field === 'system');

describe('stable read_skill directory', () => {
  it.each(['dynamic', 'dynamic-grouped'] as const)(
    'keeps the same marked tools and instruction after a pick and on a full unranked follow-up in %s',
    async (reactMode) => {
      const { builder, requests } = capture(['billing', undefined, 'shipping'], { reactMode });
      builder.skillGraph(graph(), { continuity: 'conversation', strictness: 'guard' });
      // Open registrations are not routing choices. Keep their descriptions
      // and the scoping of their tools even though the scorer omits them.
      if (reactMode === 'dynamic-grouped')
        builder.skills({ list: () => [skill('lookup')] }).selfExplain();
      const agent = builder.build();
      const decisions: unknown[] = [];
      agent.on('agentfootprint.skill.turn_routed', (e) => decisions.push(e.payload));
      await agent.run('help');
      expect(agent.checkpoint()?.skillCursor).toBe('billing');
      await agent.followUp('what else?');
      expect(agent.checkpoint()?.skillCursor).toBe('shipping');
      expect(decisions[1]).toMatchObject({
        by: 'menu',
        from: 'billing',
        offered: ['billing', 'shipping'],
        stayOffered: true,
        scores: [{ score: 0 }, { score: 0 }],
      });
      expect(requests.map(names)).toEqual([
        ['read_skill'],
        ['read_skill', 'billing_lookup'],
        ['read_skill', 'billing_lookup'],
        ['read_skill', 'shipping_lookup'],
      ]);
      expect(new Set(requests.map((req) => JSON.stringify(read(req)))).size).toBe(1);
      const directory = read(requests[0]!)?.description;
      expect(directory).toContain('billing: Guide to billing requests.');
      expect(directory).toContain('shipping: Guide to shipping requests.');
      if (reactMode === 'dynamic-grouped') {
        expect(directory).toContain('lookup: Guide to lookup requests.');
        expect(directory).toContain('self-explain:');
      }
      expect(directory).not.toMatch(/relevance|routing choice|You are in/);
      expect(requests[0]!.systemPrompt).not.toContain('a routing menu is open');
      expect(requests[1]!.systemPrompt).toContain('billing instructions.');
      expect(requests[2]!.systemPrompt).toBe(requests[1]!.systemPrompt);
      expect(JSON.stringify(requests[2]!.tools)).toBe(JSON.stringify(requests[1]!.tools));
      expect(requests[3]!.systemPrompt).toContain('shipping instructions.');
      expect(requests[3]!.systemPrompt).not.toContain('billing instructions.');
      expect(markers(requests[1]!)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'tools', boundaryIndex: 1 }),
          expect.objectContaining({ field: 'system', boundaryIndex: 2 }),
        ]),
      );
      expect(markers(requests[2]!)).toEqual(markers(requests[1]!));
    },
  );

  it('keeps a full unscored fallback discoverable and allows a guarded pick', async () => {
    const flow = skillGraph()
      .entry(skill('billing'))
      .entry(skill('shipping'))
      .entryBy({
        name: 'offline',
        score: () => {
          throw new Error('Unavailable');
        },
      })
      .build();
    const { builder, requests } = capture(['shipping']);
    const agent = builder
      .skillGraph(flow, { continuity: 'conversation', strictness: 'guard' })
      .build();
    await agent.run('order');
    expect(read(requests[0]!)?.description).toContain('shipping: Guide to shipping requests.');
    expect(read(requests[0]!)).toEqual(read(requests[1]!));
    expect(agent.checkpoint()?.skillCursor).toBe('shipping');
  });

  it('retains full positive ties, zero-score subsets and custom menu instructions', async () => {
    for (const variant of ['tie', 'subset', 'conditional', 'custom']) {
      const { builder, requests } = capture([]);
      builder.skillGraph(graph(variant === 'subset'));
      if (variant === 'conditional')
        builder.injection({
          ...skill('support'),
          trigger: { kind: 'rule', activeWhen: () => false },
        });
      if (variant === 'custom') builder.injection(defineMenuHint({ id: 'routing-help' }));
      await builder.build().run(variant === 'tie' ? 'order' : 'help');
      const first = requests[0]!;
      expect(read(first)?.description).toMatch(/routing choice[\s\S]*relevance ~50%/);
      expect(first.systemPrompt?.includes('a routing menu is open')).toBe(variant === 'custom');
      expect(first.cacheMarkers?.some((m) => m.field === 'tools')).toBe(false);
    }
  });

  it('uses only the current role view for summaries, the enum and a denied pick', async () => {
    let visible = 'billing';
    const { builder, requests } = capture(['shipping', 'billing'], {
      permissionChecker: {
        name: 'role',
        governs: ['skill_read'],
        check(request) {
          if (request.capability !== 'skill_read') return { result: 'allow' };
          if (!visible) throw new Error('No decision');
          return { result: request.target === 'skill:' + visible ? 'allow' : 'deny' };
        },
      },
    });
    const agent = builder.skillGraph(graph()).build();
    agent.on('agentfootprint.stream.tool_end', () => {
      visible = visible === 'billing' ? 'shipping' : '';
    });
    await agent.run('help');
    for (const [index, id, hidden] of [
      [0, 'billing', 'shipping'],
      [1, 'shipping', 'billing'],
    ] as const) {
      const reader = read(requests[index]!);
      expect(reader?.description).toContain(`Guide to ${id} requests.`);
      expect(reader?.inputSchema).toMatchObject({ properties: { id: { enum: [id] } } });
      expect(JSON.stringify(reader)).not.toContain(hidden);
      expect(requests[index + 1]!.messages.at(-1)?.content).toContain(
        'expected an offered skill id',
      );
    }
    expect(read(requests[2]!)).toBeUndefined();
  });

  it('keeps tree guidance only when an open skill is available', async () => {
    const a = skill('billing'),
      b = skill('shipping');
    const tree = skillGraph({ skills: [a, b], tree: decideSkill(() => true, a, b) });
    for (const open of [false, true]) {
      const { builder, requests } = capture([]);
      builder.skillGraph(tree);
      if (open) builder.skill(skill('support'));
      await builder.build().run('order');
      const reader = read(requests[0]!);
      if (open) expect(reader?.description).toMatch(/decision TREE[\s\S]*support/);
      else expect(reader).toBeUndefined();
    }
  });

  it('lets the graph refuse an off-route request before allowing the two actual moves', async () => {
    const a = skill('intake'),
      b = skill('billing'),
      c = skill('refund');
    const flow = skillGraph()
      .entry(a, { match: { keywords: ['order'] } })
      .route(a, b)
      .route(b, c)
      .build();
    const { builder, requests } = capture(['refund', 'billing', 'refund']);
    await builder.skillGraph(flow).build().run('order');
    expect(requests[1]!.messages.at(-1)?.content).toContain(
      "'refund' was not reachable from 'intake'",
    );
    expect(requests[2]!.systemPrompt).toContain('billing instructions.');
    expect(requests[3]!.systemPrompt).toContain('refund instructions.');
    expect(new Set(requests.map((req) => JSON.stringify(read(req)))).size).toBe(1);
  });
});
