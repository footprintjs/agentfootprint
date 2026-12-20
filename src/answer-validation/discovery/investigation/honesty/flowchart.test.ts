import { FlowChartExecutor } from 'footprintjs';
import { expect, it } from 'vitest';
import { buildReview } from './flowchart.js';

it('separates a proposal, scoped evidence and the independent decision in the execution record', async () => {
  const chart = buildReview('absent', 'incomplete', 1);
  const run = new FlowChartExecutor(chart);
  run.setReadTracking('full');
  await run.run();
  const state = run.getSnapshot();
  expect(Object.keys(state.subflowResults ?? {}).filter((name) => !name.includes('#'))).toEqual([
    'declaration',
    'observation',
    'verdict',
  ]);
  expect(state.sharedState).toMatchObject({
    declaration: 'absent',
    observation: 'incomplete',
    route: 'revise',
  });
});
