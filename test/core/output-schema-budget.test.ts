import { describe, expect, it, vi } from 'vitest';
import { Agent, OutputSchemaError, defineTool } from '../../src/index.js';
import type { LLMResponse } from '../../src/provider-contract/types.js';

const accepted = '{"count":0}';
const schema = { parse: (value: unknown) => value };

/** A correct next turn is always available, even when the agent must stop. */
function scripted(...turns: Partial<LLMResponse>[]) {
  const complete = vi.fn(
    async (): Promise<LLMResponse> => ({
      content: accepted,
      toolCalls: [],
      usage: { input: 1, output: 1 },
      ...turns.shift(),
    }),
  );
  return { name: 'schema-budget', complete };
}

describe('ordinary schema retries respect the remaining turn and cost budgets', () => {
  it.each([
    { maxIterations: 1, onExceed: undefined, retry: false },
    { maxIterations: 2, onExceed: undefined, retry: true },
    { maxIterations: 2, onExceed: 'halt', retry: false },
    { maxIterations: 2, onExceed: 'warn', retry: true },
  ] as const)(
    '$maxIterations turns with $onExceed cost policy',
    async ({ maxIterations, onExceed, retry }) => {
      const provider = scripted({ content: 'no JSON' });
      const agent = Agent.create({
        provider,
        model: 'mock',
        maxIterations,
        ...(onExceed && {
          pricingTable: { name: 'fixture', pricePerToken: () => 1 },
          costBudget: { usd: 0.01, onExceed },
        }),
      })
        .outputSchema(schema, { retries: 3 })
        .build();
      const answer = agent.runTyped({ message: 'Count the entries.' });
      if (retry) {
        await expect(answer).resolves.toEqual({ count: 0 });
        expect(provider.complete).toHaveBeenCalledTimes(2);
      } else {
        await expect(answer).rejects.toBeInstanceOf(OutputSchemaError);
        expect(agent.outputContractUnmet()).toMatchObject({ attempts: 1, retriesSpent: 0 });
        expect(provider.complete).toHaveBeenCalledOnce();
      }
    },
  );

  it('never starts another schema repair after the wrap-up call', async () => {
    const provider = scripted(
      { content: '', toolCalls: [{ id: 'last', name: 'count', args: {} }] },
      { content: 'no JSON' },
    );
    const execute = vi.fn(() => 0);
    const agent = Agent.create({ provider, model: 'mock', maxIterations: 1 })
      .tool(
        defineTool({
          name: 'count',
          description: 'Count the entries',
          inputSchema: { type: 'object', properties: {} },
          execute,
        }),
      )
      .outputSchema(schema, { retries: 3 })
      .build();
    await expect(agent.runTyped({ message: 'Count the entries.' })).rejects.toBeInstanceOf(
      OutputSchemaError,
    );
    expect(provider.complete).toHaveBeenCalledTimes(2);
    expect(execute).not.toHaveBeenCalled();
    expect(agent.outputContractUnmet()).toMatchObject({ attempts: 1, retriesSpent: 0 });
  });
});
