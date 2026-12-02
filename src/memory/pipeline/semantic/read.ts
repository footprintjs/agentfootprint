import { flowChart } from 'footprintjs';
import { loadRelevant, type LoadRelevantConfig } from '../../embedding/loadRelevant.js';
import { formatDefault, type FormatDefaultConfig } from '../../stages/formatDefault.js';
import { pickByBudget, type PickByBudgetConfig } from '../../stages/pickByBudget.js';
import type { MemoryState } from '../../stages/index.js';

export function buildSemanticMemoryRead(
  loadConfig: LoadRelevantConfig,
  pickConfig: PickByBudgetConfig,
  formatConfig: FormatDefaultConfig,
) {
  // ── Read subflow: LoadRelevant → PickByBudget → FormatDefault
  let readBuilder = flowChart<MemoryState>(
    'LoadRelevant',
    loadRelevant(loadConfig),
    'load-relevant',
    { description: 'Embed the query + fetch top-k semantically similar entries' },
  );
  readBuilder = pickByBudget(pickConfig)(readBuilder);
  return readBuilder
    .addFunction(
      'Format',
      formatDefault(formatConfig),
      'format-default',
      'Render selected entries as a system message',
    )
    .build();
}
