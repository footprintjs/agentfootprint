import { flowChart, type FlowChart } from 'footprintjs';
import { loadRecent, type LoadRecentConfig } from '../../stages/loadRecent.js';
import { filterByDecay } from '../../stages/filterByDecay.js';
import { summarize } from '../../stages/summarize.js';
import { pickByBudget, type PickByBudgetConfig } from '../../stages/pickByBudget.js';
import { formatDefault, type FormatDefaultConfig } from '../../stages/formatDefault.js';
import type { MemoryState } from '../../stages/index.js';
import type { DefaultPipelineConfig } from '../default.js';

export function buildDefaultMemoryRead(
  config: DefaultPipelineConfig,
  loadConfig: LoadRecentConfig,
  pickConfig: PickByBudgetConfig,
  formatConfig: FormatDefaultConfig,
): FlowChart {
  // Compose: LoadRecent → [Summarize] → [FilterByDecay] → [PickDecider →
  //          skip-empty | skip-no-budget | pick] → Format
  // pickByBudget is a builder-extension — it appends a decider + 3
  // branches to the pipeline so "why did / didn't we inject memory?" is
  // answerable via FlowRecorder.onDecision evidence, not just emit events.
  let readBuilder = flowChart<MemoryState>('LoadRecent', loadRecent(loadConfig), 'load-recent', {
    description: 'Read N most-recent entries from storage into scope.loaded',
  });
  if (config.summarize !== undefined) {
    // Directly after the load, and before every stage that trims: decay and
    // the budget picker both decide against what recall CONTAINS, and what
    // recall contains is not settled until the fold has happened.
    readBuilder = readBuilder.addFunction(
      'Summarize',
      summarize({
        ...config.summarize,
        store: config.store,
        ...(config.writeTtlMs !== undefined && { ttlMs: config.writeTtlMs }),
      }),
      'summarize',
      'Fold entries older than the verbatim tail into one stored summary entry',
    );
  }
  if (config.decay !== undefined) {
    // Before the picker: what has faded is not a budget question, and the
    // budget is better spent on entries that are still worth something.
    readBuilder = readBuilder.addFunction(
      'FilterByDecay',
      filterByDecay(config.decay),
      'filter-by-decay',
      'Drop loaded entries whose age-decayed score is below the floor',
    );
  }
  readBuilder = pickByBudget(pickConfig)(readBuilder);
  return readBuilder
    .addFunction(
      'Format',
      formatDefault(formatConfig),
      'format-default',
      'Render selected entries as a system message; writes scope.formatted',
    )
    .build();
}
