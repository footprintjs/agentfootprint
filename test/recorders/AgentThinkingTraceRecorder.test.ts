/**
 * agentThinkingTrace — builds an AgentThinkingUI `Trace` from a run.
 *
 * Functional test: a real agent reads a skill, calls a data tool, then answers —
 * and we assert the beat list (prompt → ask/return(instruction) → ask/return(data)
 * → answer) plus the data-vs-instruction classification.
 */

import { describe, it, expect } from 'vitest';
import type { LLMProvider } from 'footprintjs';
import { Agent, defineTool } from '../../src/index.js';
import { defineSkill, skillGraph, decideSkill, keywordScorer } from '../../src/injection-engine.js';
import { mock } from '../../src/llm-providers.js';
import { agentThinkingTrace } from '../../src/observe.js';

describe('agentThinkingTrace — functional (real agent run)', () => {
  it('maps a skill-then-tool run to prompt → ask/return → answer beats', async () => {
    const lookup = defineTool({
      name: 'lookup',
      description: 'returns a value',
      inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
      execute: async () => ({ value: 'found-it' }),
    });
    const triage = defineSkill({
      id: 'triage',
      description: 'investigation procedure',
      body: 'Call lookup, then answer.',
      tools: [lookup],
    });

    let i = 0;
    const provider: LLMProvider = mock({
      respond: () => {
        i++;
        if (i === 1)
          return {
            content: 'Let me load the procedure.',
            toolCalls: [{ id: 's1', name: 'read_skill', args: { id: 'triage' } }],
            usage: { input: 20, output: 8 },
            stopReason: 'tool_use',
          };
        if (i === 2)
          return {
            content: 'Now I will look it up.',
            toolCalls: [{ id: 't1', name: 'lookup', args: { q: 'x' } }],
            usage: { input: 40, output: 10 },
            stopReason: 'tool_use',
          };
        return {
          content: 'The answer is found-it.',
          toolCalls: [],
          usage: { input: 50, output: 12 },
          stopReason: 'stop',
        };
      },
    });

    const att = agentThinkingTrace({ agent: 'Bot', model: 'mock', asker: 'oncall' });
    const agent = Agent.create({ provider, model: 'mock', maxIterations: 5 })
      .system('')
      .skill(triage)
      .watch(att)
      .build();

    await agent.run({ message: 'is it healthy?' });

    const trace = att.getTrace({ task: 'is it healthy?' });

    // Header
    expect(trace.agent).toBe('Bot');
    expect(trace.model).toBe('mock');
    expect(trace.asker).toBe('oncall');
    expect(trace.task).toBe('is it healthy?');

    // First beat is the prompt
    expect(trace.steps[0]).toMatchObject({ kind: 'prompt', brain: 'is it healthy?' });

    // The skill arrives as an INSTRUCTION reply
    const skillReturn = trace.steps.find(
      (s) => s.kind === 'return' && (s as { replyType?: string }).replyType === 'instruction',
    );
    expect(skillReturn, 'a read_skill return should classify as instruction').toBeTruthy();
    expect((skillReturn as { skill?: string }).skill).toBe('triage');

    // The data tool arrives as a DATA reply
    const dataReturn = trace.steps.find(
      (s) => s.kind === 'return' && (s as { toolName?: string }).toolName === 'lookup',
    );
    expect((dataReturn as { replyType?: string }).replyType).toBe('data');

    // A tool request is observable even though the provider preamble stays private.
    const lookupAsk = trace.steps.find(
      (s) => s.kind === 'ask' && (s as { toolName?: string }).toolName === 'lookup',
    );
    expect(lookupAsk).toBeTruthy();
    expect((lookupAsk as { brain?: string }).brain).toContain('called the `lookup` tool');
    expect(JSON.stringify(trace)).not.toContain('look it up');

    // The final beat is the answer
    const last = trace.steps[trace.steps.length - 1]!;
    expect(last.kind).toBe('answer');
    expect((last as { answer?: { headline?: string } }).answer?.headline).toContain('found-it');
    // tokens accrued onto the beats
    expect(trace.steps.some((s) => s.cost.tokens > 0)).toBe(true);
  });

  it('starts a fresh trace per run (run-scoped)', async () => {
    const att = agentThinkingTrace();
    const provider: LLMProvider = mock({ reply: 'hi' });
    const agent = Agent.create({ provider, model: 'mock' }).system('').watch(att).build();
    await agent.run({ message: 'one' });
    await agent.run({ message: 'two' });
    const trace = att.getTrace({ task: 'two' });
    // Only the second run's single answer beat (plus the prompt) — no carryover.
    expect(trace.steps.filter((s) => s.kind === 'answer')).toHaveLength(1);
  });
});

/**
 * Commentary engine — each beat's `brain` is filled from agentfootprint's OWN
 * commentary engine (the same one the Lens uses), so AgentThinkingUI's Notepad /
 * caption never show a blank line, and the prose is consumer-overridable via
 * `commentaryTemplates`.
 */
describe('agentThinkingTrace — commentary engine fills every beat', () => {
  function buildLookupAgent(att: ReturnType<typeof agentThinkingTrace>, raw = false) {
    const lookup = defineTool({
      name: 'lookup',
      description: 'returns a value',
      inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
      execute: async () => ({ value: 'found-it' }),
    });
    let i = 0;
    const provider: LLMProvider = mock({
      respond: () => {
        i++;
        if (i === 1)
          return {
            content: 'Looking it up.',
            toolCalls: [{ id: 't1', name: 'lookup', args: { q: 'x' } }],
            usage: { input: 40, output: 10 },
            stopReason: 'tool_use',
          };
        return {
          content: 'Done — found-it.',
          toolCalls: [],
          usage: { input: 50, output: 12 },
          stopReason: 'stop',
        };
      },
    });
    const builder = Agent.create({ provider, model: 'mock', maxIterations: 5 })
      .system('')
      .tool(lookup)
      .watch(att);
    if (raw) builder.answerLayer(false);
    return builder.build();
  }

  it('return beats carry engine prose (never blank) with the agent as the actor', async () => {
    const att = agentThinkingTrace({ agent: 'Bot', model: 'mock' });
    await buildLookupAgent(att).run({ message: 'q' });
    const trace = att.getTrace({ task: 'q' });

    const dataReturn = trace.steps.find(
      (s) => s.kind === 'return' && (s as { toolName?: string }).toolName === 'lookup',
    ) as { brain?: string } | undefined;
    expect(dataReturn, 'lookup return beat exists').toBeTruthy();
    // Default 'stream.tool_end' template, with appName ('Bot') as the actor.
    expect(dataReturn!.brain).toContain('returned its result');
    expect(dataReturn!.brain).toContain('Bot');
    expect(dataReturn!.brain!.length).toBeGreaterThan(0);
  });

  it('commentaryTemplates override changes the prose (one engine, consumer voice)', async () => {
    const att = agentThinkingTrace({
      agent: 'Bot',
      commentaryTemplates: { 'stream.tool_end': 'TOOL DONE ✓' },
    });
    await buildLookupAgent(att).run({ message: 'q' });
    const trace = att.getTrace({ task: 'q' });

    const dataReturn = trace.steps.find(
      (s) => s.kind === 'return' && (s as { toolName?: string }).toolName === 'lookup',
    ) as { brain?: string } | undefined;
    expect(dataReturn!.brain).toBe('TOOL DONE ✓');
  });

  it('with explicit raw streaming the model preamble wins on the first ask', async () => {
    const att = agentThinkingTrace({ agent: 'Bot' });
    await buildLookupAgent(att, true).run({ message: 'q' });
    const trace = att.getTrace({ task: 'q' });
    const ask = trace.steps.find(
      (s) => s.kind === 'ask' && (s as { toolName?: string }).toolName === 'lookup',
    ) as { brain?: string } | undefined;
    // The model said "Looking it up." — that wins over the generic engine line.
    expect(ask!.brain).toBe('Looking it up.');
  });
});

/**
 * Extended thinking — Claude's chain-of-thought (`stream.thinking_end` blocks)
 * is attached to the beat so AgentThinkingUI can render it in the callout.
 * Driven with synthetic emits (the real path needs a thinking-capable provider).
 */
describe('agentThinkingTrace — extended thinking on the beat', () => {
  type Ev = Parameters<ReturnType<typeof agentThinkingTrace>['onEmit']>[0];
  const ev = (name: string, payload: unknown): Ev =>
    ({
      name,
      payload,
      pipelineId: 'p1',
      subflowPath: '',
      stageName: '',
      runtimeStageId: 'x#0',
      timestamp: 0,
    } as unknown as Ev);

  it("attaches the iteration's reasoning to its first ask", () => {
    const att = agentThinkingTrace({ agent: 'Bot' });
    att.onEmit(
      ev('agentfootprint.stream.llm_end', {
        content: 'I will look it up.',
        toolCallCount: 1,
        usage: { input: 10, output: 5 },
        durationMs: 100,
      }),
    );
    att.onEmit(
      ev('agentfootprint.stream.thinking_end', {
        iteration: 1,
        blockCount: 1,
        totalChars: 30,
        blocks: [{ type: 'thinking', content: 'Reason: check fc1/3 counters first.' }],
      }),
    );
    att.onEmit(
      ev('agentfootprint.stream.tool_start', {
        toolName: 'get_status',
        toolCallId: 't1',
        args: { port: 'fc1/3' },
      }),
    );
    att.onEmit(
      ev('agentfootprint.stream.tool_end', {
        toolCallId: 't1',
        result: { ok: true },
        durationMs: 5,
      }),
    );

    const ask = att.getTrace({ task: 'q' }).steps.find((s) => s.kind === 'ask') as
      | { thinking?: string }
      | undefined;
    expect(ask?.thinking).toContain('check fc1/3 counters first');
  });

  it('back-fills reasoning onto a terminal answer (thinking_end fires after llm_end)', () => {
    const att = agentThinkingTrace({ agent: 'Bot' });
    att.onEmit(
      ev('agentfootprint.stream.llm_end', {
        content: 'Done.',
        toolCallCount: 0,
        usage: { input: 10, output: 5 },
        durationMs: 100,
      }),
    );
    att.onEmit(
      ev('agentfootprint.stream.thinking_end', {
        iteration: 1,
        blockCount: 1,
        totalChars: 12,
        blocks: [{ type: 'thinking', content: 'Final reasoning before answering.' }],
      }),
    );

    const answer = att.getTrace({ task: 'q' }).steps.find((s) => s.kind === 'answer') as
      | { thinking?: string }
      | undefined;
    expect(answer?.thinking).toContain('Final reasoning');
  });

  it('leaves `thinking` undefined when no reasoning blocks are emitted', () => {
    const att = agentThinkingTrace({ agent: 'Bot' });
    att.onEmit(
      ev('agentfootprint.stream.llm_end', {
        content: 'go',
        toolCallCount: 1,
        usage: { input: 1, output: 1 },
      }),
    );
    att.onEmit(
      ev('agentfootprint.stream.tool_start', { toolName: 't', toolCallId: 't1', args: {} }),
    );
    const ask = att.getTrace({ task: 'q' }).steps.find((s) => s.kind === 'ask') as
      | { thinking?: string }
      | undefined;
    expect(ask?.thinking).toBeUndefined();
  });
});

/**
 * Skill-graph routing (proposal 002 — full root fix): when a `skillGraph()` routes
 * a skill, the iteration's first beat LEADS with the routing decision (which skill
 * + why), so the Notepad opens with the "semantic dataflow", then the reasoning.
 */
describe('agentThinkingTrace — skill-graph routing leads the iteration', () => {
  it('a tree route prepends the routing narration to the first beat brain', async () => {
    const probe = defineSkill({ id: 'probe-skill', description: 'd', body: 'b' });
    const fallback = defineSkill({ id: 'fallback-skill', description: 'd', body: 'b' });
    const graph = skillGraph()
      .tree(decideSkill((c) => /probe/.test(c.userMessage), probe, fallback, 'probe intent?'))
      .build();
    const provider: LLMProvider = mock({ reply: 'All good.' });
    const att = agentThinkingTrace({ agent: 'Bot' });
    const agent = Agent.create({ provider, model: 'mock', maxIterations: 3 })
      .system('')
      .skillGraph(graph)
      .watch(att)
      .build();

    await agent.run({ message: 'please probe it' });
    const answer = att
      .getTrace({ task: 'please probe it' })
      .steps.find((s) => s.kind === 'answer') as { brain?: string } | undefined;

    expect(answer?.brain).toContain('routed to'); // the routing lead-in
    expect(answer?.brain).toContain('probe-skill'); // the chosen skill
    expect(answer?.brain).toContain('probe intent?'); // the matched predicate
    expect(answer?.brain).toContain('All good.'); // LLM content preserved after the lead
  });

  it('no skillGraph routing → no lead-in (brain is just the LLM content)', async () => {
    const provider: LLMProvider = mock({ reply: 'Plain answer.' });
    const att = agentThinkingTrace({ agent: 'Bot' });
    const agent = Agent.create({ provider, model: 'mock' }).system('').watch(att).build();
    await agent.run({ message: 'hi' });
    const answer = att.getTrace({ task: 'hi' }).steps.find((s) => s.kind === 'answer') as
      | { brain?: string }
      | undefined;
    expect(answer?.brain).toBe('Plain answer.'); // unchanged — no routing prepended
  });

  it('narrates the routing ONCE across iterations (context.evaluated re-fires each turn)', async () => {
    const peek = defineTool({
      name: 'peek',
      description: 'p',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => ({ ok: true }),
    });
    const probe = defineSkill({ id: 'probe-skill', description: 'd', body: 'b', tools: [peek] });
    const fallback = defineSkill({ id: 'fallback-skill', description: 'd', body: 'b' });
    const graph = skillGraph()
      .tree(decideSkill((c) => /probe/.test(c.userMessage), probe, fallback, 'probe intent?'))
      .build();
    let i = 0;
    const provider: LLMProvider = mock({
      respond: () => {
        i++;
        return i === 1
          ? {
              content: 'peeking',
              toolCalls: [{ id: 't1', name: 'peek', args: {} }],
              stopReason: 'tool_use',
            }
          : { content: 'done', toolCalls: [], stopReason: 'stop' };
      },
    });
    const att = agentThinkingTrace({ agent: 'Bot' });
    const agent = Agent.create({ provider, model: 'mock', maxIterations: 4 })
      .system('')
      .skillGraph(graph)
      .watch(att)
      .build();
    await agent.run({ message: 'please probe it' });

    const brains = att
      .getTrace({ task: 'x' })
      .steps.map((s) => (s as { brain?: string }).brain ?? '');
    // The skill stays active across both iterations, so context.evaluated re-fires
    // with the SAME routing — but the lead-in appears exactly once.
    expect(brains.filter((b) => b.includes('routed to'))).toHaveLength(1);
  });

  it('a witnessed start-rule route on a CASCADE graph says its sentence once, not twice', async () => {
    // Two records carry the same evidence — the cascade's `turn_routed` verdict
    // and the hop's `cursorMove` — and since 9.28.0 both narrate the identical
    // sentence. The lead must state the fact once.
    const graph = skillGraph()
      .entry(defineSkill({ id: 'ops', description: 'zone audits', body: 'b' }), {
        match: { keywords: ['zone'] },
      })
      .entry(defineSkill({ id: 'billing', description: 'refunds', body: 'b' }), {
        match: { intent: 'refund', examples: ['refund my order'] },
      })
      .classify(keywordScorer())
      .build();
    const att = agentThinkingTrace({ agent: 'Bot' });
    const agent = Agent.create({
      provider: mock({ reply: 'All good.' }),
      model: 'mock',
      maxIterations: 3,
    })
      .system('')
      .skillGraph(graph)
      .watch(att)
      .build();
    await agent.run({ message: 'please audit zone 12' });

    const answer = att.getTrace({ task: 'audit' }).steps.find((s) => s.kind === 'answer') as
      | { brain?: string }
      | undefined;
    const sentence =
      'A declared start rule routed this turn to `ops` because the message said “zone”.';
    expect(answer?.brain).toContain(sentence);
    expect(answer?.brain?.split(sentence)).toHaveLength(2); // exactly one occurrence
    expect(answer?.brain).toContain('All good.');
  });
});

/**
 * Tool catalog ("what the model saw"): each LLM call's `stream.llm_start` carries
 * the tool menu (name + description) the model had at its disposal; the recorder
 * attaches it to that iteration's first beat so an expert can expand it next to
 * the model's reasoning to debug tool selection.
 */
describe('agentThinkingTrace — tools the model saw', () => {
  it('attaches the tool menu (name + description) to the answer beat', async () => {
    const peek = defineTool({
      name: 'peek',
      description: 'Peek at a stored value',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => ({ ok: true }),
    });
    const provider: LLMProvider = mock({ reply: 'all good' });
    const att = agentThinkingTrace({ agent: 'Bot' });
    const agent = Agent.create({ provider, model: 'mock', maxIterations: 3 })
      .system('')
      .tool(peek)
      .watch(att)
      .build();
    await agent.run({ message: 'q' });

    const answer = att.getTrace({ task: 'q' }).steps.find((s) => s.kind === 'answer') as
      | { toolsSeen?: { name: string; description?: string }[] }
      | undefined;
    expect(answer?.toolsSeen).toBeTruthy();
    const peekSeen = answer!.toolsSeen!.find((t) => t.name === 'peek');
    expect(peekSeen).toBeTruthy();
    expect(peekSeen!.description).toBe('Peek at a stored value');
  });

  it('attaches the tool menu to the first ask of a tool-calling iteration', async () => {
    const peek = defineTool({
      name: 'peek',
      description: 'Peek at a stored value',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => ({ ok: true }),
    });
    let i = 0;
    const provider: LLMProvider = mock({
      respond: () => {
        i++;
        return i === 1
          ? {
              content: 'peeking',
              toolCalls: [{ id: 't1', name: 'peek', args: {} }],
              stopReason: 'tool_use',
            }
          : { content: 'done', toolCalls: [], stopReason: 'stop' };
      },
    });
    const att = agentThinkingTrace({ agent: 'Bot' });
    const agent = Agent.create({ provider, model: 'mock', maxIterations: 4 })
      .system('')
      .tool(peek)
      .watch(att)
      .build();
    await agent.run({ message: 'q' });

    const ask = att.getTrace({ task: 'q' }).steps.find((s) => s.kind === 'ask') as
      | { toolsSeen?: { name: string; description?: string }[] }
      | undefined;
    expect(
      ask?.toolsSeen?.some((t) => t.name === 'peek' && t.description === 'Peek at a stored value'),
    ).toBe(true);
  });

  it('no tools → no toolsSeen on the beat', async () => {
    const provider: LLMProvider = mock({ reply: 'hi' });
    const att = agentThinkingTrace({ agent: 'Bot' });
    const agent = Agent.create({ provider, model: 'mock' }).system('').watch(att).build();
    await agent.run({ message: 'q' });
    const answer = att.getTrace({ task: 'q' }).steps.find((s) => s.kind === 'answer') as
      | { toolsSeen?: unknown }
      | undefined;
    expect(answer?.toolsSeen).toBeUndefined();
  });
});

/**
 * Turn-start routing verdicts (SG-C, 9.16.0/9.17.0): `skill.turn_routed` fires
 * BEFORE iteration 1 and `skill.route_conflict` at batch evaluation — both are
 * narrated by the commentary engine and LEAD the next beat, exactly like the
 * `context.evaluated` routing line, so the story rail opens with the verdict.
 */
describe('agentThinkingTrace — routing verdicts lead the beat', () => {
  type Ev = Parameters<ReturnType<typeof agentThinkingTrace>['onEmit']>[0];
  const ev = (name: string, payload: unknown): Ev =>
    ({
      name,
      payload,
      pipelineId: 'p1',
      subflowPath: '',
      stageName: '',
      runtimeStageId: 'x#0',
      timestamp: 0,
    } as unknown as Ev);
  const policy = { nearTieMargin: 0.1, menuSize: 3 };

  it('a turn_routed verdict leads the answer beat brain', () => {
    const att = agentThinkingTrace({ agent: 'Bot' });
    att.onEmit(ev('agentfootprint.skill.turn_routed', { by: 'entry', to: 'billing', policy }));
    att.onEmit(
      ev('agentfootprint.stream.llm_end', {
        content: 'done',
        toolCallCount: 0,
        usage: { input: 1, output: 1 },
      }),
    );
    const answer = att.getTrace({ task: 'q' }).steps.find((s) => s.kind === 'answer');
    expect(answer?.brain).toBe('A declared start rule routed this turn to `billing`.\n\ndone');
  });

  it('a route_conflict line queues BEHIND a pending verdict — neither overwrites the other', () => {
    const att = agentThinkingTrace({ agent: 'Bot' });
    att.onEmit(
      ev('agentfootprint.skill.turn_routed', {
        by: 'intent',
        to: 'shipping',
        scorer: 'keyword',
        scores: [
          { id: 'shipping', score: 0.87, relevance: 0.62 },
          { id: 'billing', score: 0.21, relevance: 0.38 },
        ],
        policy,
      }),
    );
    att.onEmit(
      ev('agentfootprint.skill.route_conflict', {
        iteration: 1,
        winner: { toolName: 'get_order', target: 'shipping' },
        losers: [{ toolName: 'check_charge', target: 'billing' }],
      }),
    );
    att.onEmit(
      ev('agentfootprint.stream.llm_end', {
        content: 'done',
        toolCallCount: 0,
        usage: { input: 1, output: 1 },
      }),
    );
    const answer = att.getTrace({ task: 'q' }).steps.find((s) => s.kind === 'answer');
    const brain = answer?.brain ?? '';
    const verdictAt = brain.indexOf('decisively matched `shipping`');
    const conflictAt = brain.indexOf('Two tool results wanted different next skills');
    expect(verdictAt).toBeGreaterThanOrEqual(0);
    expect(conflictAt).toBeGreaterThan(verdictAt);
    expect(brain).toContain('scored 0.87 vs 0.21 runner-up');
    expect(brain.endsWith('done')).toBe(true);
  });
});

describe('AttTrace.at — the stage each beat was recorded under (9.99.0)', () => {
  it('is index-aligned with steps, names no stage for the prompt, and names the recorded stage for every other beat', async () => {
    const provider: LLMProvider = mock({
      replies: [
        { toolCalls: [{ id: 'c1', name: 'echo', args: { text: 'hi' } }] },
        { content: 'done' },
      ],
    });
    const agent = Agent.create({ provider, model: 'mock', maxIterations: 3 })
      .tool(
        defineTool({
          name: 'echo',
          description: 'echo',
          inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
          execute: async (a: { text: string }) => a.text,
        }),
      )
      .build();
    const rec = agentThinkingTrace(agent);
    await agent.run({ message: 'say hi' });
    const trace = rec.getTrace();
    expect(trace.at).toBeDefined();
    expect(trace.at!.length).toBe(trace.steps.length);
    expect(trace.at![0]).toBe('');
    for (let i = 1; i < trace.steps.length; i++) expect(trace.at![i]).toMatch(/#\d+$/);
  });
});

describe('the tool call id rides the ask and the return beats (9.111.0)', () => {
  type Ev = Parameters<ReturnType<typeof agentThinkingTrace>['onEmit']>[0];
  const ev = (name: string, payload: unknown): Ev =>
    ({
      name,
      payload,
      pipelineId: 'p1',
      subflowPath: '',
      stageName: '',
      runtimeStageId: 'x#0',
      timestamp: 0,
    } as unknown as Ev);

  it('stamps toolCallId on both beats of a call, so a reader can join a beat to its ledger rows without guessing', () => {
    const att = agentThinkingTrace();
    att.onEmit(ev('agentfootprint.stream.llm_start', { iteration: 1 }));
    att.onEmit(
      ev('agentfootprint.stream.tool_start', {
        toolName: 'get_status',
        toolCallId: 'call-42',
        args: { port: 'fc1/3' },
      }),
    );
    att.onEmit(
      ev('agentfootprint.stream.tool_end', {
        toolCallId: 'call-42',
        result: { ok: true },
        durationMs: 5,
      }),
    );
    const steps = att.getTrace({ task: 'q' }).steps as ReadonlyArray<{
      kind: string;
      toolCallId?: string;
    }>;
    const ask = steps.find((s) => s.kind === 'ask');
    const ret = steps.find((s) => s.kind === 'return');
    expect(ask?.toolCallId).toBe('call-42');
    expect(ret?.toolCallId).toBe('call-42');
    // The prompt beat carries none: it is not a call.
    expect(steps.find((s) => s.kind === 'prompt')).not.toHaveProperty('toolCallId');
  });
});
