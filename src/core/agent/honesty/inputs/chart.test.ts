import { describeChart } from 'footprintjs';
import { describe, expect, it, vi } from 'vitest';
import { buildInputsSubflow } from './chart.js';

describe('input argument chart', () => {
  it.each([false, true])('preserves the declared stage order (sources: %s)', (sources) => {
    const toolOfFor = vi.fn(() => () => undefined);
    const chart = buildInputsSubflow({ toolOfFor, ...(sources ? { sources: {} } : {}) });
    const guide = describeChart(chart).split('## Stages')[1] ?? '';
    const stages = [...guide.matchAll(/^- \*\*[^*]+\*\* \(`([^`]+)`/gm)].map((match) => match[1]);

    expect(stages).toEqual([
      'declare-arguments',
      'verify-arguments',
      'record-arguments',
      'resolve-arguments',
    ]);
    expect(guide).toContain(
      sources
        ? 'the source the model declared, checked'
        : 'the declared default, or the model',
    );
    expect(toolOfFor).not.toHaveBeenCalled();
  });
});
