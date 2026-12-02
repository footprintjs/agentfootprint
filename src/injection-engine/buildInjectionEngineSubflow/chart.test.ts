import { describeChart, FlowChartExecutor } from 'footprintjs';
import { expect, it } from 'vitest';
import { buildInjectionEngineSubflow } from '../../doors/context.js';
import { buildObservedInjectionEngine } from '../buildInjectionEngineSubflow.js';
import { evaluateInjections } from '../evaluator.js';

it('describes the four native stages in their existing order', () => {
  const guide = describeChart(buildInjectionEngineSubflow({ injections: [] }));
  const stages = [...guide.matchAll(/^\s*- \*\*(\w+)\*\* \(`([^`]+)`, stage\)/gm)];
  expect(stages.map(([, name, id]) => [name, id])).toEqual([
    ['Gather', 'gather'],
    ['Evaluate', 'evaluate'],
    ['Route', 'route'],
    ['Delta', 'delta'],
  ]);
});

it('publishes a detached visibility result before the observed evaluator runs', async () => {
  const ids = ['hidden-skill'];
  const order: string[] = [];
  const observed = buildObservedInjectionEngine(
    {
      injections: [],
      async hiddenSkillIds() {
        order.push('gather');
        return ids;
      },
    },
    (_scope, injections, context, hidden) => {
      order.push('evaluate');
      expect(hidden).toEqual(ids);
      expect(hidden).not.toBe(ids);
      expect(context.hiddenSkillIds).toEqual(ids);
      return evaluateInjections(injections, context);
    },
  );

  const executor = new FlowChartExecutor(observed);
  await executor.run({ input: { userMessage: 'check visibility' } });
  expect(order).toEqual(['gather', 'evaluate']);
  expect(executor.getSnapshot().sharedState.hiddenSkillIds).toEqual(ids);
});
