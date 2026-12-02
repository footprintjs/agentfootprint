import { flowChart } from 'footprintjs';
import { formatDefault, type FormatDefaultConfig } from '../../stages/formatDefault.js';
import { loadRecent, type LoadRecentConfig } from '../../stages/loadRecent.js';
import { pickByBudget, type PickByBudgetConfig } from '../../stages/pickByBudget.js';
import type { MemoryState } from '../../stages/index.js';

export function buildEphemeralMemoryRead(
  loadConfig: LoadRecentConfig,
  pickConfig: PickByBudgetConfig,
  formatConfig: FormatDefaultConfig,
) {
  let readBuilder = flowChart<MemoryState>('LoadRecent', loadRecent(loadConfig), 'load-recent', {
    description: 'Read N most-recent entries from storage into scope.loaded (read-only)',
  });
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
