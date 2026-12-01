import { describeChart } from 'footprintjs';
import { expect, it, vi } from 'vitest';
import { buildResultsSubflow } from './chart.js';

it('describes the four result stages in their execution order without resolving a tool', () => {
  const toolOfFor = vi.fn(() => () => undefined);
  const guide = describeChart(buildResultsSubflow({ toolOfFor })).split('## Stages')[1] ?? '';
  const stages = [...guide.matchAll(/^- \*\*[^*]+\*\* \(`([^`]+)`/gm)].map((match) => match[1]);

  expect(stages).toEqual([
    'declare-results',
    'verify-results',
    'record-results',
    'resolve-results',
  ]);
  expect(guide).toContain('One period row per judged call');
  expect(toolOfFor).not.toHaveBeenCalled();
});
