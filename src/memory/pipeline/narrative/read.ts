import { flowChart } from 'footprintjs';
import { formatAsNarrative, type FormatAsNarrativeConfig } from '../../beats/formatAsNarrative.js';
import { loadRecent, type LoadRecentConfig } from '../../stages/loadRecent.js';
import { pickByBudget, type PickByBudgetConfig } from '../../stages/pickByBudget.js';
import type { MemoryState } from '../../stages/index.js';

export function buildNarrativeMemoryRead(
  loadConfig: LoadRecentConfig,
  pickConfig: PickByBudgetConfig,
  formatConfig: FormatAsNarrativeConfig,
) {
  // ── Read subflow: LoadRecent → PickByBudget (decider + 3 branches) → FormatAsNarrative
  let readBuilder = flowChart<MemoryState>('LoadRecent', loadRecent(loadConfig), 'load-recent', {
    description: 'Load N most-recent beats from storage into scope.loaded',
  });
  readBuilder = pickByBudget(pickConfig)(readBuilder);
  return readBuilder
    .addFunction(
      'Format',
      formatAsNarrative(formatConfig),
      'format-as-narrative',
      'Compose selected beats into a story paragraph; writes scope.formatted',
    )
    .build();
}
