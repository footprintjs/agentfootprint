import type { TypedScope } from 'footprintjs';
import { commitRunRedaction } from '../run/commitRunRedaction.js';
import type { AgentState } from '../types.js';
import type { SeedStageDeps } from './seed.js';

export function seedWithTurnStart(
  deps: SeedStageDeps,
  body: (scope: TypedScope<AgentState>) => void | Promise<void>,
): typeof body {
  // The run's redaction is committed FIRST — before the input chain, which can
  // stop or pause the run — so every checkpoint a policy-covered run leaves
  // carries the policy it was covered by (`Agent · resume` refuses one that
  // kept names out without it). The body keeps its own shape: sync stays sync.
  return (scope) => {
    commitRunRedaction(scope);
    if (deps.verificationPlanPin !== undefined)
      scope.verificationPlanPin = deps.verificationPlanPin;
    const seeded = body(scope);
    if (!deps.catalog || deps.hostDecision) return seeded;
    const catalog = deps.catalog;
    return Promise.resolve(seeded).then(async () => {
      if (scope.messageDeniedPhase === 'input') return;
      const runId = deps.getCurrentRunId();
      if (!runId) throw new Error('Catalog requires a native run');
      const { startCatalog } = await import('../turnResourceCatalog/runtime.js');
      await startCatalog(scope, catalog, runId);
    });
  };
}
