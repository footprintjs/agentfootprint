import { flowChart, type FlowChart } from 'footprintjs';
import { createComposeStage } from './compose.js';
import type { MessagesSlotConfig, MessagesSubflowState } from './types.js';

/**
 * Build the Messages slot subflow.
 *
 * Mount with:
 *   builder.addSubFlowChartNext(SUBFLOW_IDS.MESSAGES, buildMessagesSlot(cfg), 'Messages', {
 *     inputMapper: (parent) => ({ messages: parent.messages, iteration: parent.iteration }),
 *     outputMapper: (sf) => ({ messagesInjections: sf.messagesInjections }),
 *   })
 */
export function buildMessagesSlot(config: MessagesSlotConfig = {}): FlowChart {
  return flowChart<MessagesSubflowState>('Compose', createComposeStage(config), 'compose', {
    description: 'Compose messages slot',
  }).build();
}
