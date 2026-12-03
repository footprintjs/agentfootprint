import { describe, expect, it } from 'vitest';
import { willDispatch } from './willDispatch.js';

describe('willDispatch — the one dispatch test', () => {
  it.each([
    [{ callCount: 1, iteration: 1, maxIterations: 10 }, true],
    [{ callCount: 0, iteration: 1, maxIterations: 10 }, false],
    [{ callCount: 2, iteration: 10, maxIterations: 10 }, false],
    [{ callCount: 2, iteration: 3, maxIterations: 10, costBudgetHit: true }, true],
    [
      {
        callCount: 2,
        iteration: 3,
        maxIterations: 10,
        costBudgetHit: true,
        costBudgetOnExceed: 'warn',
      },
      true,
    ],
    [
      {
        callCount: 2,
        iteration: 3,
        maxIterations: 10,
        costBudgetHit: true,
        costBudgetOnExceed: 'halt',
      },
      false,
    ],
    // The run's tools are off after the evidence revision (an enforcing
    // answer validation): a call the model returns anyway never runs.
    [{ callCount: 1, iteration: 3, maxIterations: 10, toolsOff: true }, false],
    [{ callCount: 1, iteration: 3, maxIterations: 10, toolsOff: false }, true],
  ] as const)('%j → %s', (values, dispatches) => {
    expect(willDispatch(values)).toBe(dispatches);
  });
});
