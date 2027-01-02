import { FlowchartRunner } from './flowchartAsRunner/runner.js';
import type { FlowchartAsRunnerOptions } from './flowchartAsRunner/types.js';

export type { FlowchartAsRunnerOptions } from './flowchartAsRunner/types.js';

/**
 * Run a typed footprintjs chart on its own or as a step of another runner.
 * Write your fields on the scope and finish with a step that returns nothing.
 * As with any native mount, an explicit terminal return replaces that state.
 * End a fork with a plain step to select from the final state.
 *
 * The selector runs before a parent can see the result. A pause defers it
 * until resume. A missing or blank answer fails the run.
 */
export function flowchartAsRunner<State extends object>(
  options: FlowchartAsRunnerOptions<State>,
): FlowchartRunner<State> {
  for (const key of ['id', 'name', 'version'] as const) {
    if (typeof options?.[key] !== 'string' || options[key].trim() === '') {
      throw new TypeError(`flowchartAsRunner: ${key} must be nonblank text`);
    }
  }
  const chart = options.flowchart;
  if (!chart?.root || !chart.buildTimeStructure || !chart.stageMap) {
    throw new TypeError('flowchartAsRunner: flowchart must be a built footprintjs chart');
  }
  if (typeof options.answer !== 'function') {
    throw new TypeError('flowchartAsRunner: answer must be a function');
  }
  return new FlowchartRunner(options);
}
