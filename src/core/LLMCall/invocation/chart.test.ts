import { describeChart, listMounts } from 'footprintjs';
import { expect, it } from 'vitest';
import { buildInvocationChart } from './chart.js';
import type { CallChartOptions } from './options.js';

const options: CallChartOptions = {
  provider: {
    name: 'local',
    async complete() {
      throw new Error('Inspecting the chart must not call the provider.');
    },
  },
  model: 'local',
  systemPromptValue: 'Read the invoice.',
  recordReceiptValue: true,
  recordSystemPromptValue: false,
  runIdOf: () => 'chart-inspection',
};

it('preserves the inner stage and slot addresses with optional thinking', () => {
  const ordinary = buildInvocationChart(options);
  const thinking = buildInvocationChart({
    ...options,
    thinkingHandler: { id: 'local', normalize: () => [] },
  });

  expect(listMounts(ordinary).map(({ subflowId }) => subflowId)).toEqual([
    'sf-system-prompt',
    'sf-messages',
  ]);
  expect(listMounts(thinking).map(({ subflowId }) => subflowId)).toEqual([
    'sf-system-prompt',
    'sf-messages',
    'sf-thinking',
  ]);
  expect(describeChart(ordinary)).toMatch(
    /Initialize.*\x60seed\x60[\s\S]*\x60call-llm\x60[\s\S]*\x60extract-final\x60/,
  );
});
