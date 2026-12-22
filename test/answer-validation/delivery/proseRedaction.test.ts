import type { RedactionPolicy } from 'footprintjs';
import { describe, expect, it, vi } from 'vitest';
import { answerDelivery } from '../../../src/doors/observe.js';
import { conversationRedaction } from '../../../src/doors/security.js';
import { Agent, defineTool } from '../../../src/index.js';
import { mock } from '../../../src/providers.js';

const answer = 'A restart was requested on cluster-7.';
const events = [{ cluster: 'cluster-7', op: 'restart' }];

async function review(redact?: RedactionPolicy, omitHistory = false) {
  const agent = Agent.create({
    model: 'offline',
    redact,
    provider: mock({
      thinkingMs: 0,
      chunkDelayMs: 0,
      replies: [{ toolCalls: [{ name: 'search', id: 'c1', args: {} }] }, answer],
    }),
  })
    .tool(
      defineTool({
        name: 'search',
        description: 'Read restart requests',
        inputSchema: { type: 'object', properties: {} },
        execute: () => events,
      }),
    )
    .build();
  const reviewProse = vi.fn(() => true);
  try {
    const result = await answerDelivery(
      agent,
      async () => {
        const reply = await agent.run('Was a restart requested on cluster-7?');
        if (omitHistory) {
          const saved = agent.getLastSnapshot()!;
          vi.spyOn(agent, 'getLastSnapshot').mockReturnValue({
            ...saved,
            sharedState: { ...saved.sharedState, history: undefined },
          });
        }
        return reply;
      },
      { mode: 'review', allowed: () => true, reviewProse },
    ).read();
    // The live fold can read the lookup even if the served record cannot.
    const live = await agent.assessment();
    expect(live?.checked).toContainEqual(
      expect.objectContaining({ check: 'result-shape', ran: 1, of: 1 }),
    );
    expect(live?.keptOut).toBeUndefined();
    return { result, reviewProse };
  } finally {
    await agent.shutdown();
  }
}

describe('Prose review requires the retained lookup', () => {
  it.each<[string, RedactionPolicy]>([
    ['the conversation', conversationRedaction()],
    ['history', { keys: ['history'] }],
    ['the result content', { fields: { history: ['2.content'] } }],
    ['the call arguments', { fields: { history: ['1.toolCalls.0.args'] } }],
    ['the call settlement', { keys: ['settledToolCalls'] }],
  ])('withholds before asking for prose permission when masking %s', async (_, mask) => {
    const { result, reviewProse } = await review(mask);
    expect(result).toEqual({ kind: 'withheld' });
    expect(reviewProse).not.toHaveBeenCalled();
  });

  it('withholds when the served history is absent', async () => {
    const { result, reviewProse } = await review(undefined, true);
    expect(result).toEqual({ kind: 'withheld' });
    expect(reviewProse).not.toHaveBeenCalled();
  });

  it.each([{ keys: ['userMessage'] }, { fields: { history: ['1.content'] } }])(
    'still labels an authorized review with an unrelated mask %j',
    async (mask) => {
      const { result } = await review(mask);
      expect(result).toEqual({
        kind: 'review',
        text: 'Unable to verify the full answer. Human judgment required.\n' + answer,
      });
    },
  );
});
