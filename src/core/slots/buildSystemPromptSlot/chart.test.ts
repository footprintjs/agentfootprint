import { describeChart, FlowChartExecutor } from 'footprintjs';
import { expect, it } from 'vitest';
import { Agent, buildAgentMessageApiChart, LLMCall, servedAt } from '../../../index.js';
import { buildMessageApiChart } from '../../agent/buildMessageApiChart.js';
import { mock } from '../../../llm-providers.js';
import { buildSystemPromptSlot } from '../buildSystemPromptSlot.js';

const prompt = 'Keep the café response concise.';

function wireTap() {
  const prompts: Array<string | undefined> = [];
  const provider = mock({
    respond(request) {
      prompts.push(request.systemPrompt);
      return 'done';
    },
  });
  return { prompts, provider };
}

it.each(['classic', 'dynamic', 'dynamic-grouped', 'LLMCall'] as const)(
  '%s preserves the provider bytes, recorded source and saved prompt',
  async (caller) => {
    const { prompts, provider } = wireTap();
    const options = { provider, model: 'mock', recordSystemPrompt: true };
    const runner =
      caller === 'LLMCall'
        ? LLMCall.create(options).system(prompt).build()
        : Agent.create({ ...options, reactMode: caller })
            .system(prompt)
            .build();
    const injected: unknown[] = [];
    const emittedPrompts: Array<string | undefined> = [];
    runner.on('agentfootprint.context.injected', ({ payload }) => {
      if (payload.slot === 'system-prompt') injected.push(payload);
    });
    runner.on('agentfootprint.stream.llm_start', ({ payload }) => {
      emittedPrompts.push(payload.systemPromptText);
    });
    try {
      expect(await runner.run({ message: 'go' })).toBe('done');
      expect(prompts).toEqual([prompt]);
      expect(emittedPrompts).toEqual(prompts);
      expect(injected).toMatchObject([
        { source: 'base', reason: caller === 'LLMCall' ? 'LLMCall.system()' : 'Agent.system()' },
      ]);
      const saved = JSON.parse(JSON.stringify(runner.getLastSnapshot()));
      expect(servedAt(saved, 1)?.system.text).toBe(prompt);
    } finally {
      await runner.shutdown();
    }
  },
);

it.each([
  { name: 'Agent messageAPI', build: buildAgentMessageApiChart, field: 'finalContent' },
  { name: 'internal messageAPI', build: buildMessageApiChart, field: 'answer' },
] as const)('$name mounts the same slot and sends its prompt bytes', async ({ build, field }) => {
  const { prompts, provider } = wireTap();
  const chart = build({ provider, model: 'mock', systemPrompt: prompt, tools: [] });
  const executor = new FlowChartExecutor(chart);
  const entries: string[] = [];
  executor.attachCombinedRecorder({
    id: 'system-prompt-slot',
    onSubflowEntry(event) {
      if (event.subflowId === 'sf-system-prompt') entries.push(event.subflowId);
    },
  });
  await executor.run({ input: { message: 'go' } });
  expect(entries).toEqual(['sf-system-prompt']);
  expect(prompts).toEqual([prompt]);
  expect(executor.getSnapshot().sharedState[field]).toBe('done');
});

it('describes the same native compose stage', () => {
  const chart = buildSystemPromptSlot({ prompt });
  expect(describeChart(chart)).toContain(
    '**Compose** (`compose`, stage) — Compose system-prompt slot',
  );
});
