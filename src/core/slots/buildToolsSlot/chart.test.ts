import { describeChart, FlowChartExecutor } from 'footprintjs';
import { expect, it } from 'vitest';
import { Agent, buildAgentMessageApiChart, defineTool, LLMCall } from '../../../index.js';
import { mock } from '../../../llm-providers.js';
import { INJECTION_KEYS } from '../../../lib/conventions.js';
import { COMPOSITION_KEYS } from '../../../recorders/core/types.js';
import { buildMessageApiChart } from '../../agent/buildMessageApiChart.js';
import { buildToolsSlot } from '../buildToolsSlot.js';

const schema = {
  name: 'measure',
  description: 'Measure the café temperature',
  inputSchema: { type: 'object' as const, properties: { city: { type: 'string' } } },
};
const tool = defineTool({ ...schema, execute: () => '20 °C' });
const wire = JSON.stringify([tool.schema]);

function captureRequest() {
  const requests: string[] = [];
  const provider = mock({
    respond(request) {
      requests.push(JSON.stringify(request.tools ?? []));
      return 'done';
    },
  });
  return { requests, provider };
}

it.each(['classic', 'dynamic', 'dynamic-grouped'] as const)(
  '%s sends the complete schema and records the same offer',
  async (reactMode) => {
    const { requests, provider } = captureRequest();
    const agent = Agent.create({ provider, model: 'mock', reactMode }).tool(tool).build();
    const recorded: unknown[] = [];
    agent.on('agentfootprint.context.injected', ({ payload }) => {
      if (payload.slot === 'tools') recorded.push(payload);
    });
    try {
      expect(await agent.run({ message: 'go' })).toBe('done');
      expect(requests).toEqual([wire]);
      expect(recorded).toMatchObject([{ source: 'registry', sourceId: 'measure' }]);
    } finally {
      await agent.shutdown();
    }
  },
);

it('the public MessageAPI chart mounts Tools, writes the offer, then serves it', async () => {
  const { requests, provider } = captureRequest();
  const executor = new FlowChartExecutor(
    buildAgentMessageApiChart({
      provider,
      model: 'mock',
      systemPrompt: 'measure',
      tools: [tool.schema],
    }),
  );
  const observed: string[] = [];
  const keys = [INJECTION_KEYS.TOOLS, 'toolSchemas', COMPOSITION_KEYS.SLOT_COMPOSED];
  executor.attachCombinedRecorder({
    id: 'tools-slot-writes',
    onSubflowEntry(event) {
      if (event.subflowId === 'sf-tools') observed.push(event.subflowId);
    },
    onWrite(event) {
      if (event.runtimeStageId?.includes('sf-tools/') && keys.includes(event.key)) {
        observed.push(event.key);
      }
    },
  });
  await executor.run({ input: { message: 'go' } });
  expect(executor.getSnapshot().sharedState.finalContent).toBe('done');
  expect(observed).toEqual(['sf-tools', ...keys]);
  expect(requests).toEqual([wire]);
});

it('standalone LLMCall leaves Tools unmounted and sends no schema', async () => {
  const { requests, provider } = captureRequest();
  const runner = LLMCall.create({ provider, model: 'mock' }).build();
  try {
    expect(describeChart(runner.getSpec())).not.toContain('sf-tools');
    expect(await runner.run({ message: 'go' })).toBe('done');
    expect(requests).toEqual(['[]']);
  } finally {
    await runner.shutdown();
  }
});

it('the internal MessageAPI proof leaves Tools unmounted and sends no schema', async () => {
  const { requests, provider } = captureRequest();
  const chart = buildMessageApiChart({
    provider,
    model: 'mock',
    systemPrompt: 'measure',
    tools: [],
  });
  expect(describeChart(chart)).not.toContain('sf-tools');
  const executor = new FlowChartExecutor(chart);
  await executor.run({ input: { message: 'go' } });
  expect(executor.getSnapshot().sharedState.answer).toBe('done');
  expect(requests).toEqual(['[]']);
});

it('the chart describes the two native stages in order', () => {
  const guide = describeChart(buildToolsSlot({ tools: [] }));
  const discover = '**Discover** (`discover`, stage) — Discover provider tools';
  const compose = '**Compose** (`compose`, stage) — Compose tools slot';
  expect(guide).toContain(discover);
  expect(guide).toContain(compose);
  expect(guide.indexOf(discover)).toBeLessThan(guide.indexOf(compose));
});
