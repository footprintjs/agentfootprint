import { flowChart, type FlowChart } from 'footprintjs';
import type { ThinkingHandler } from '../../../thinking/types.js';
import { normalizeThinkingStage, type NormalizeThinkingState } from './normalize.js';

/** Wrap a configured handler in the recorded NormalizeThinking subflow. */
export function buildThinkingSubflow(handler: ThinkingHandler, providerName: string): FlowChart {
  const handlerId = handler.id;
  return flowChart<NormalizeThinkingState>(
    'Normalize',
    normalizeThinkingStage(handler, providerName, handlerId),
    `thinking-${handlerId}`,
    { description: `Normalize ${handlerId} thinking blocks` },
  ).build();
}
