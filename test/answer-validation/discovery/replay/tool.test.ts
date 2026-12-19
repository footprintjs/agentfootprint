import { expect, it, vi } from 'vitest';
import { Agent } from '../../../../src/core/Agent.js';
import { mock } from '../../../../src/adapters/llm/MockProvider.js';
import { explainFindingTool } from '../../../../src/trace-toolpack/explainFinding.js';
import type { ToolExecutionContext } from '../../../../src/tools/tools.js';
import type { FindingProofStep } from '../../../../src/answer-validation/discovery/replay/types.js';
import { run } from './fixture.js';

it('an agent can follow only the served links back through recovery to the original binding', async () => {
  const { reader, calls } = await run('recovered');
  const tool = explainFindingTool(reader);
  const seen = new Map<string, FindingProofStep>();
  const queue = new Set(['answer']);
  let turns = 0;
  const provider = mock({
    respond({ messages }) {
      if (turns > 0) {
        const reply = messages.find((m) => m.role === 'tool' && m.toolCallId === 'call-' + turns);
        if (typeof reply?.content !== 'string') throw Error('No tool reply');
        expect(reply.content).not.toMatch(/private|sha256|runId|inputId|payments/);
        const step: FindingProofStep = JSON.parse(reply.content.split('\n')[0]);
        expect(step.status).toBe('recorded');
        seen.set(step.id, step);
        for (const link of step.parents) if (!seen.has(link.step)) queue.add(link.step);
      }
      const step = queue.values().next().value;
      if (step === undefined) return 'The first source had no matches. The second reported 96.';
      queue.delete(step);
      turns++;
      return { toolCalls: [{ id: 'call-' + turns, name: 'explain_finding', args: { step } }] };
    },
  });
  const agent = Agent.create({ provider, model: 'scripted', maxIterations: 20 }).tool(tool).build();
  await agent.run({ message: 'What did the authorized follow-up find?' });
  const steps = [...seen.values()];
  expect(steps).toHaveLength(18);
  expect(steps.find((s) => s.stage === 'bind')?.facts.scopes).toEqual(['east', 'west']);
  expect(steps.find((s) => s.stage === 'plan')?.facts).toMatchObject({
    strategy: 'source-a',
    version: '1',
    selection: 'exact-match',
  });
  expect(steps.some((s) => s.facts.recovery === 'next-scope')).toBe(true);
  expect(steps.filter((s) => s.facts.reason === 'authorized')).toHaveLength(2);
  expect(steps.filter((s) => s.stage === 'read').map((s) => s.facts)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ scope: 'east', matches: 0 }),
      expect.objectContaining({ scope: 'west', matches: 96 }),
    ]),
  );
  expect(calls()).toBe(2);
});

it('the agent cannot redirect the tool to another pin or retain access on a later call', async () => {
  const { reader } = await run('direct');
  const read = vi.fn(reader.read);
  let permit = true;
  const source = { ...reader, read, authorize: () => permit };
  const tool = explainFindingTool(source);
  const context = { toolCallId: 'explain', iteration: 1 } as ToolExecutionContext;
  source.pin = (await run('empty')).proof.pin;
  const outside = { step: 'answer', runId: 'other' };
  expect(await tool.execute(outside, context)).toEqual({ status: 'unavailable' });
  expect(read).not.toHaveBeenCalled();
  expect(await tool.execute({ step: 'answer' }, context)).toMatchObject({
    facts: { answer: 'found' },
  });
  permit = false;
  expect(await tool.execute({ step: 'answer' }, context)).toEqual({ status: 'unavailable' });
  expect(read).toHaveBeenCalledTimes(1);
});
