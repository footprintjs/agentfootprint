/**
 * Tools slot subflow builder
 *
 * Pattern: Builder (returns a FlowChart mountable via addSubFlowChartNext).
 * Role:    Layer-3 context engineering. Resolves the tools list the LLM
 *          sees on this iteration — one InjectionRecord per exposed tool.
 * Emits:   None directly; ContextRecorder sees the writes.
 *
 */

import type { FlowChart } from 'footprintjs';
import { buildToolsSlotChart } from './buildToolsSlot/chart.js';
import type { ToolsSlotConfig } from './buildToolsSlot/types.js';

export type { ServedToolParties } from './commitServedTools.js';
/**
 * Compose's provider discovery shared with dispatch in one native component.
 * Independent mounts never share executable tools or repeat the list call.
 */
export type { ProviderToolCache } from './discoverTools.js';
export type { ToolParty } from '../../tools/toolParty.js';
export type { ToolsSlotConfig, ToolsSlotRuntime } from './buildToolsSlot/types.js';
export { mergeWire } from './buildToolsSlot/mergeWire.js';

// LENS · tool-description + tool-list · request-ephemeral
// reads: hiddenSkillIds ← the mount's input, resolved by the Injection Engine this iteration
//        (owner: src/injection-engine/buildInjectionEngineSubflow/gather.ts · hiddenSkillIdsOf)
//        the read_skill offer ← readSkillFor({currentSkillId, hiddenSkillIds, menu}) → buildReadSkillTool
//        menu ← scope.turnRoute.offered while outstanding; step narrowing ← scope.stepPointer + stepPlan
//        parked tools ← scope.parkedToolNames (owner: src/maps/engagement/lease.ts · advanceEngagement)
// law: may omit, never deny; every clause anchored to the call it was composed on.
/**
 * Build the Tools slot subflow.
 *
 * Mount with:
 *   builder.addSubFlowChartNext(SUBFLOW_IDS.TOOLS, buildToolsSlot(cfg), 'Tools', {
 *     inputMapper: (parent) => ({ iteration: parent.iteration }),
 *     outputMapper: (sf) => ({ toolsInjections: sf.toolsInjections, toolSchemas: sf.toolSchemas }),
 *   })
 */
export function buildToolsSlot(config: ToolsSlotConfig): FlowChart {
  return buildToolsSlotChart(config);
}
