import type { TypedScope } from 'footprintjs';
import type { InjectionEngineArgs, InjectionEngineConfig, InjectionEngineState } from './types.js';

export function makeGatherStage(resolveHidden: InjectionEngineConfig['hiddenSkillIds']) {
  return resolveHidden === undefined
    ? gatherStage
    : async (scope: TypedScope<InjectionEngineState>): Promise<void> => {
        gatherStage(scope);
        scope.$setValue('hiddenSkillIds', await hiddenSkillIdsOf(resolveHidden, scope));
      };
}

/** Observability-only: record what this turn is being evaluated against. */
function gatherStage(scope: TypedScope<InjectionEngineState>): void {
  const args = scope.$getArgs<InjectionEngineArgs>();
  scope.$setValue('injectionContextSummary', {
    iteration: args.iteration ?? 1,
    historyLength: args.history?.length ?? 0,
    lastToolName: args.lastToolResult?.toolName,
    activatedInjectionCount: args.activatedInjectionIds?.length ?? 0,
  });
}

// FOLD · the one owner of scope.hiddenSkillIds — which skill ids this caller's role may not see, this iteration
// consumers read this and never re-derive it: the Evaluate stage (cursor + activation, via
// `../types.ts` · isHiddenSkill), and, through the mount's outputMapper, the tools slot's read_skill offer,
// toolCalls/execution/catalogOperations.ts · dispatchRoster, the read_skill gate, the propose-transition refusal, callLLM's ontology piece.
// detached: yes — a plain string[].
/**
 * Resolve the role-hidden skill ids for this pass. Resolved HERE, at the top
 * of the engine, because activation is decided on this pass and nothing may
 * decide before the answer is in. Its errors are NOT swallowed: the agent's
 * resolver already hides a skill whose check throws, and a resolver that
 * fails as a whole fails the iteration — nothing is composed or activated
 * from a policy that did not answer.
 */
async function hiddenSkillIdsOf(
  resolve: (scope: object) => Promise<readonly string[]> | readonly string[],
  scope: object,
): Promise<readonly string[]> {
  const asked = resolve(scope);
  return [...(asked instanceof Promise ? await asked : asked)];
}
