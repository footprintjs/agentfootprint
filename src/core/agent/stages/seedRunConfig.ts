import type { TypedScope } from 'footprintjs';
import type { AgentState, RunConfig } from '../types.js';

/** Record only settings supplied for this run. Never persist the host's whole option object. */
export function seedRunConfig(
  scope: TypedScope<AgentState>,
  resolved: RunConfig | undefined,
): void {
  if (resolved?.model !== undefined) scope.resolvedModel = resolved.model;
  if (resolved?.instructions !== undefined) scope.resolvedInstructions = resolved.instructions;
  if (typeof resolved?.appendedInstructions === 'string')
    scope.resolvedAppendedInstructions = resolved.appendedInstructions;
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
