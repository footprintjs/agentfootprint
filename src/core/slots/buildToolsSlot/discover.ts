import type { TypedScope } from 'footprintjs';
import { discoverTools } from '../discoverTools.js';
import type { PreparedToolsSlot } from './prepare.js';
import type { ToolsSlotConfig, ToolsSubflowState } from './types.js';

export function makeDiscoverStage(config: ToolsSlotConfig, prepared: PreparedToolsSlot) {
  const { toolProvider, defaultHiddenSkillIds, toolClaimants } = prepared;
  // Stage 1 — Discover: consult the external ToolProvider (if any) and
  // resolve its Tool[] for this iteration. ALWAYS runs (even when no
  // provider) so the trace shape is consistent across agents — the
  // no-provider path early-returns in microseconds. When a provider IS
  // set, this stage owns the entire async-discovery boundary:
  //
  //   • own runtimeStageId (e.g., `sf-tools/discover#7`) so KeyedStore
  //     and SequenceStore can scope per-discovery latency / errors
  //   • own InOutRecorder boundary (entry/exit pair)
  //   • own narrative entry separating "I called the hub" from "I built
  //     the slot"
  //   • emits `tools.discovery_started`, `tools.discovery_completed` (or
  //     `tools.discovery_failed`) with timing + provider id
  const discoverStage = async (scope: TypedScope<ToolsSubflowState>): Promise<void> => {
    const runtime = config.runtime?.(scope);
    if (runtime?.servedTools) delete runtime.servedTools.selection;
    if (!toolProvider) return;
    await discoverTools(scope, {
      provider: toolProvider,
      cache: runtime?.providerToolCache,
      defaultHiddenSkillIds,
      ...(toolClaimants && { claimants: toolClaimants }),
      callerIdentity: config.callerIdentity?.(scope),
    });
  };
  return discoverStage;
}
