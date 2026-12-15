import { describe, expect, it } from 'vitest';
import { Agent, defineTool, type LLMRequest, type PermissionChecker } from '../../src/index.js';
import { defineSkill, skillGraph, keywordScorer, decideSkill } from '../../src/doors/context.js';
import { invokeModelGateway, mock } from '../../src/doors/providers.js';

const compact = { readSkillDescription: 'compact' } as const;
const skill = (id: string) =>
  defineSkill({
    id,
    description: `Guide to ${id} requests. `.repeat(12),
    body: `${id} instructions.`,
  });
const read = (req: LLMRequest) => req.tools?.find((tool) => tool.name === 'read_skill');
const script = (ids: string[], options: Partial<Parameters<typeof Agent.create>[0]> = {}) => {
  const requests: LLMRequest[] = [];
  const provider = mock({
    respond(request) {
      const id = ids[requests.length];
      requests.push(request);
      return id === undefined
        ? 'done'
        : {
            toolCalls: [{ id: 'call-' + requests.length, name: 'read_skill', args: { id } }],
            stopReason: 'tool_use',
          };
    },
  });
  const builder = Agent.create({ provider, model: 'mock', ...options }).system('Help with orders.');
  return { builder, requests };
};

describe('readSkillDescription', () => {
  it('reduces the tool bytes across two moves while preserving the off-route refusal and the delivered bodies', async () => {
    const walk = async (short: boolean) => {
      const a = skill('intake'),
        b = skill('billing'),
        c = skill('refund');
      const graph = skillGraph()
        .entry(a, { match: { keywords: ['order'] } })
        .route(a, b)
        .route(b, c)
        .build();
      const { builder, requests } = script(['refund', 'billing', 'refund'], short ? compact : {});
      const agent = builder.skillGraph(graph).build();
      const rejected: unknown[] = [];
      agent.on('agentfootprint.skill.rejected', (e) => rejected.push(e.payload));
      await agent.run('order');
      expect(rejected).toHaveLength(1);
      expect(requests).toHaveLength(4);
      expect(requests[1]!.messages.at(-1)?.content).toContain(
        "'refund' was not reachable from 'intake'",
      );
      expect(requests[2]!.systemPrompt).toContain('billing instructions.');
      expect(requests[3]!.systemPrompt).toContain('refund instructions.');
      return requests;
    };
    const ordinary = await walk(false),
      reduced = await walk(true);
    expect(read(ordinary[0]!)?.description).toContain("You are in 'intake'");
    expect(new Set(ordinary.map((req) => read(req)?.description)).size).toBe(3);
    expect(new Set(reduced.map((req) => JSON.stringify(read(req)))).size).toBe(1);
    const bytes = (req: LLMRequest) => Buffer.byteLength(JSON.stringify(req.tools));
    reduced.forEach((req, i) => {
      const reader = read(req)!;
      expect(reader.inputSchema).toEqual(read(ordinary[i]!)!.inputSchema);
      for (const id of ['intake', 'billing', 'refund']) expect(reader.description).toContain(id);
      expect(bytes(req)).toBeLessThan(bytes(ordinary[i]!));
      expect(req.systemPrompt).toBe(ordinary[i]!.systemPrompt);
      expect(req.messages).toEqual(ordinary[i]!.messages);
    });
  });

  it('sends a stable marked reader through the gateway across an accepted pick', async () => {
    const model = 'us.anthropic.claude-sonnet-4-6';
    const bodies: { tools: { name: string; cache_control?: unknown }[] }[] = [];
    const gateway = invokeModelGateway({
      model,
      baseUrl: 'https://gateway.invalid',
      apiKeyHeader: 'api-key',
      apiKey: 'fixture',
      fetch: async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        const pick = bodies.length === 1;
        return Response.json({
          id: 'reply-' + bodies.length,
          model,
          role: 'assistant',
          content: pick
            ? [{ type: 'tool_use', id: 'pick', name: 'read_skill', input: { id: 'billing' } }]
            : [{ type: 'text', text: 'done' }],
          usage: { input_tokens: 10, output_tokens: 1 },
          stop_reason: pick ? 'tool_use' : 'end_turn',
        });
      },
    });
    const provider = {
      ...gateway,
      stream: undefined,
      promptCaching: { mode: 'breakpoints', maxBreakpoints: 4, reportsUsage: true } as const,
    };
    const intake = skill('intake');
    const graph = skillGraph()
      .entry(intake, { match: { keywords: ['order'] } })
      .route(intake, skill('billing'))
      .build();
    await Agent.create({ provider, model, ...compact })
      .system('Help with orders.')
      .skillGraph(graph)
      .build()
      .run('order');
    expect(bodies).toHaveLength(2);
    expect(bodies[0]!.tools).toMatchObject([
      { name: 'read_skill', cache_control: { type: 'ephemeral' } },
    ]);
    expect(bodies[1]!.tools).toEqual(bodies[0]!.tools);
  });

  it.each(['declared', 'listed'] as const)(
    'keeps %s body delivery and tool scoping for an ordinary skill',
    async (skillContext) => {
      const { builder, requests } = script(['billing'], { ...compact, skillContext });
      const lookup = defineTool({
        name: 'lookup',
        description: 'Look up a bill.',
        inputSchema: { type: 'object' },
        execute: () => 'ok',
      });
      const agent = builder
        .skill(
          defineSkill({
            id: 'billing',
            description: 'A detailed guide.',
            body: 'Find the invoice.',
            tools: [lookup],
            autoActivate: 'currentSkill',
          }),
        )
        .build();
      await agent.run('order');
      const first = requests[0]!,
        second = requests[1]!;
      expect(read(first)?.description).toContain('billing');
      expect(read(first)?.description).not.toContain('A detailed guide.');
      expect(first.tools?.some((tool) => tool.name === 'lookup')).toBe(skillContext === 'listed');
      expect(second.tools?.some((tool) => tool.name === 'lookup')).toBe(true);
      expect(second.systemPrompt?.includes('Find the invoice.')).toBe(skillContext === 'declared');
      expect(second.messages.at(-1)?.content.includes('Find the invoice.')).toBe(
        skillContext === 'listed',
      );
    },
  );

  it('keeps the ranked choice while outstanding and the ids after the pick', async () => {
    const graph = skillGraph()
      .entry(skill('billing'), { match: { intent: 'refund', examples: ['refund my order'] } })
      .entry(skill('shipping'), {
        match: { intent: 'delivery', examples: ['track my order delivery'] },
      })
      .classify(keywordScorer())
      .build();
    const { builder, requests } = script(['billing'], compact);
    await builder.skillGraph(graph).build().run('my order');
    expect(read(requests[0]!)?.description).toMatch(/routing choice[\s\S]*relevance ~\d+%/);
    expect(requests[1]!.systemPrompt).toContain('billing instructions.');
    expect(read(requests[1]!)?.description).not.toContain('routing choice');
    expect(read(requests[1]!)?.description).toContain('shipping');
  });

  it('resolves visibility again, refuses hidden ids and withholds the reader when the checker stops answering', async () => {
    let visibility = 'billing';
    const permissionChecker: PermissionChecker = {
      name: 'role',
      governs: ['skill_read'],
      check: (req) => {
        if (req.capability !== 'skill_read') return { result: 'allow' };
        if (!visibility) throw new Error('No decision');
        return { result: req.target === 'skill:' + visibility ? 'allow' : 'deny' };
      },
    };
    const { builder, requests } = script(['payroll', 'billing'], { ...compact, permissionChecker });
    const agent = builder.skill(skill('payroll')).skill(skill('billing')).build();
    agent.on('agentfootprint.stream.tool_end', () => {
      visibility = visibility === 'billing' ? 'payroll' : '';
    });
    await agent.run('order');
    for (const [i, visible, hidden] of [
      [0, 'billing', 'payroll'],
      [1, 'payroll', 'billing'],
    ] as const) {
      const reader = read(requests[i]!)!;
      expect(reader.inputSchema).toMatchObject({ properties: { id: { enum: [visible] } } });
      expect(JSON.stringify(reader)).not.toContain(hidden);
      const result = requests[i + 1]!.messages.at(-1)?.content;
      expect(result).toContain('expected an offered skill id');
      expect(result).not.toContain(hidden);
    }
    expect(read(requests[2]!)).toBeUndefined();
  });

  it('withholds the reader on a closed tree and preserves the open skill guidance on a mixed tree', async () => {
    const a = skill('billing'),
      b = skill('shipping');
    const tree = skillGraph({ skills: [a, b], tree: decideSkill(() => true, a, b) });
    for (const open of [false, true]) {
      const { builder, requests } = script([], compact);
      builder.skillGraph(tree);
      if (open) builder.skill(skill('helper'));
      await builder.build().run('order');
      const reader = read(requests[0]!);
      if (open) expect(reader?.description).toMatch(/decision TREE[\s\S]*helper/);
      else expect(reader).toBeUndefined();
    }
  });

  it('rejects invalid values from untyped callers', () => {
    expect(() => script([], { readSkillDescription: 'off' as never }).builder.build()).toThrow(
      /readSkillDescription/,
    );
  });
});
