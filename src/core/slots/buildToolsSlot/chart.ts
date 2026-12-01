import { flowChart, type FlowChart } from 'footprintjs';
import { makeComposeStage } from './compose.js';
import { makeDiscoverStage } from './discover.js';
import { prepareToolsSlot } from './prepare.js';
import type { ToolsSlotConfig, ToolsSubflowState } from './types.js';

export function buildToolsSlotChart(config: ToolsSlotConfig): FlowChart {
  const prepared = prepareToolsSlot(config);
  const discoverStage = makeDiscoverStage(config, prepared);
  const composeStage = makeComposeStage(config, prepared);

  return flowChart<ToolsSubflowState>('Discover', discoverStage, 'discover', {
    description: 'Discover provider tools',
  })
    .addFunction('Compose', composeStage, 'compose', 'Compose tools slot')
    .build();
}
