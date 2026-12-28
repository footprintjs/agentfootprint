/**
 * Security — a result rule is looked up once for each result, and what was found is what runs.
 *
 *   is there a rule? ──▶ run it
 *
 * A rule object can change at any time: a reload swaps its hook, or a getter answers from settings. Looked up twice, a
 * hook that was there first and gone a moment later let the model read a result that the rule refuses.
 */
import { describe, expect, it } from 'vitest';

import { Agent, defineTool, type ToolMiddleware } from '../../../src/index.js';
import type { LLMProvider } from '../../../src/provider-contract/types.js';
import { resultRulesOf, runToolAfterChain } from '../../../src/tools/runChain.js';

const SECRET = 'SECRET ROW';

/** A rule that refuses every result, for as many look-ups as `there` says. */
function ruleThere(there: number) {
  const looked = { up: 0 };
  const rule = {
    name: 'refuses',
    onToolCall: () => ({ kind: 'allow' }),
    get onToolResult() {
      looked.up += 1;
      if (looked.up > there) return undefined;
      return () => ({ kind: 'deny', reason: 'Not available.' });
    },
  } as unknown as ToolMiddleware;
  return { looked, rule };
}

async function whatTheModelReads(rule: ToolMiddleware): Promise<string> {
  let read = '';
  const provider: LLMProvider = {
    name: 'mock',
    complete: async ({ messages }) => {
      const result = messages.find(({ role }) => role === 'tool');
      if (result !== undefined) read = JSON.stringify(result.content);
      return {
        content: result === undefined ? '' : 'done',
        toolCalls: result === undefined ? [{ id: 't', name: 'look_up', args: {} }] : [],
        usage: { input: 1, output: 1 },
        stopReason: result === undefined ? 'tool_use' : 'stop',
      };
    },
  };
  const tool = defineTool({
    name: 'look_up',
    description: 'looks something up',
    inputSchema: { type: 'object', properties: {} },
    execute: () => SECRET,
  } as never);
  const agent = Agent.create({ provider, model: 'mock' }).tool(tool).toolMiddleware(rule).build();
  await agent.run({ message: 'go' });
  return read;
}

describe('a result rule', () => {
  it('that goes away right after it was found still refuses the result', async () => {
    const { looked, rule } = ruleThere(1);
    expect(await whatTheModelReads(rule)).toBe('"Not available."');
    expect(looked.up).toBe(1);
  });

  it('is looked up once for each result', async () => {
    const { looked, rule } = ruleThere(Number.POSITIVE_INFINITY);
    const rules = resultRulesOf([rule, { name: 'other', onToolCall: () => ({ kind: 'allow' }) }]);
    expect(rules).toHaveLength(1);
    const verdict = await runToolAfterChain(rules, {
      toolName: 'look_up',
      toolCallId: 't',
      iteration: 1,
      args: {},
      result: SECRET,
      history: [],
    });
    expect(verdict).toMatchObject({ kind: 'deny', reason: 'Not available.' });
    expect(looked.up).toBe(1);
  });
});
