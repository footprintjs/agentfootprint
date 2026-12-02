import { describeChart } from 'footprintjs';
import { expect, it } from 'vitest';
import { InMemoryStore } from '../../store/index.js';
import { defaultPipeline } from '../default.js';

it('places optional summarization and decay between the load and budget decision', () => {
  const store = new InMemoryStore();
  const ordinary = defaultPipeline({ store });
  const configured = defaultPipeline({
    store,
    summarize: { recent: 2, llm: async () => 'fixture summary' },
    decay: { halfLifeMs: 60_000 },
  });

  const ordinaryRead = describeChart(ordinary.read);
  expect(ordinaryRead).not.toContain('`summarize`');
  expect(ordinaryRead).not.toContain('`filter-by-decay`');
  const configuredRead = describeChart(configured.read);
  const stages = configuredRead
    .split('\n')
    .filter((line) => line.startsWith('- **'))
    .map((line) => line.split('`')[1]);
  expect(stages.slice(0, 4)).toEqual([
    'load-recent',
    'summarize',
    'filter-by-decay',
    'pick-decider',
  ]);
  expect(describeChart(configured.write)).toBe(describeChart(ordinary.write));
});
