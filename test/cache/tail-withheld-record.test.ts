/**
 * The conversation-tail marker's withheld reason, end to end: an agent whose
 * system prompt carries a piece with no cache policy (`'never'`) gets no tail
 * marker, and the cache decision's own record (`sf-cache`) says which piece
 * withheld it. An agent with nothing volatile records no reason at all.
 */
import { describe, expect, it } from 'vitest';
import { Agent, defineTool } from '../../src/index.js';
import { defineInstruction } from '../../src/injection-engine.js';
import { mock } from '../../src/llm-providers.js';

const lookup = defineTool({
  name: 'lookup',
  description: 'Look a thing up.',
  inputSchema: { type: 'object', properties: {} },
  execute: () => 'found',
});

async function run(volatile: boolean) {
  let builder = Agent.create({
    provider: mock({
      replies: [{ toolCalls: [{ id: 'c1', name: 'lookup', args: {} }] }, { content: 'done' }],
    }),
    model: 'mock',
    maxIterations: 3,
  })
    .system('You look things up.')
    .tool(lookup);
  if (volatile)
    builder = builder.instruction(
      defineInstruction({ id: 'clock', activeWhen: () => true, prompt: 'The time is now.' }),
    );
  const agent = builder.build();
  await agent.run({ message: 'find it' });
  // One `sf-cache#<n>` entry per call: the decision's own record of that call.
  const results = (agent.getLastSnapshot()!.subflowResults ?? {}) as Record<
    string,
    { readonly treeContext?: { readonly globalContext?: Record<string, unknown> } }
  >;
  return Object.entries(results)
    .filter(([key]) => key.startsWith('sf-cache#'))
    .map(([, entry]) => entry.treeContext?.globalContext ?? {});
}

describe('the cache decision records why the conversation marker was left off', () => {
  it('a never-cached system piece: the sf-cache record names it, and no tail marker is offered', async () => {
    const decisions = await run(true);
    expect(decisions.length).toBeGreaterThan(0);
    for (const decision of decisions) {
      expect(decision.cacheTailWithheld).toBe(
        'the prefix is not cacheable: system entry instructions:clock is not cacheable this iteration',
      );
      expect(
        (decision.cacheMarkers as { reason: string }[]).some((m) =>
          m.reason.startsWith('conversation tail'),
        ),
      ).toBe(false);
    }
  });

  it('nothing volatile: the tail is placed and no reason key is written', async () => {
    const decisions = await run(false);
    expect(decisions.length).toBeGreaterThan(0);
    for (const decision of decisions) expect(decision).not.toHaveProperty('cacheTailWithheld');
  });
});
