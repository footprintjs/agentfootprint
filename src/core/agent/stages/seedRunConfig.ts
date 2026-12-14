import type { TypedScope } from 'footprintjs';
import type { AgentState, RunConfig } from '../types.js';

/** Record only settings supplied for this run. Never persist the host's whole option object. */
export function seedRunConfig(
  scope: TypedScope<AgentState>,
  resolved: RunConfig | undefined,
  bindTurnData?: (read: NonNullable<RunConfig['currentTurnData']>) => void,
): void {
  if (resolved?.model !== undefined) scope.resolvedModel = resolved.model;
  if (resolved?.instructions !== undefined) scope.resolvedInstructions = resolved.instructions;
  if (typeof resolved?.appendedInstructions === 'string')
    scope.resolvedAppendedInstructions = resolved.appendedInstructions;
  let read: RunConfig['currentTurnData'];
  try {
    read = resolved?.currentTurnData;
  } catch {
    throw new TypeError('Current turn data reader is unavailable.');
  }
  if (read !== undefined) {
    if (typeof read !== 'function' || !bindTurnData)
      throw new TypeError('Expected a current turn data reader.');
    bindTurnData(read);
    scope.resolvedCurrentTurnData = true;
  }
  const parallel = resolved?.parallelToolCalls;
  if (parallel !== undefined) {
    if (typeof parallel !== 'boolean')
      throw new TypeError('Expected parallelToolCalls to be boolean.');
    scope.resolvedParallelToolCalls = parallel;
  }
  const layout = resolved?.cacheLayout;
  if (!layout) return;
  const afterMemory =
    typeof layout.afterMemory === 'string' && layout.afterMemory.length > 0
      ? layout.afterMemory
      : undefined;
  const long = layout.stablePrefixTtl === 'long';
  if (afterMemory || long)
    scope.resolvedCacheLayout = {
      ...(afterMemory && { afterMemory }),
      ...(long && { stablePrefixTtl: 'long' }),
    };
}
