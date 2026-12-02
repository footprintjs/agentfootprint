import { flowChart, type FlowChart } from 'footprintjs';
import { deltaStage } from './delta.js';
import { makeEvaluateStage } from './evaluate.js';
import { makeGatherStage } from './gather.js';
import { routeStage } from './routeInjections.js';
import type { EvaluateInScope, InjectionEngineConfig, InjectionEngineState } from './types.js';

/** The native agent can retain private implementation references for this decision. */
export function buildObservedInjectionEngine(
  config: InjectionEngineConfig,
  evaluate?: EvaluateInScope,
): FlowChart {
  const injections = config.injections;

  const resolveHidden = config.hiddenSkillIds;
  const gather = makeGatherStage(resolveHidden);

  return flowChart<InjectionEngineState>('Gather', gather, 'gather', {
    description:
      "Snapshot this turn's injection inputs (iteration, history, last tool, LLM-activated)",
  })
    .addFunction(
      'Evaluate',
      makeEvaluateStage(
        injections,
        config.nextSkill,
        config.explainNextSkill,
        config.supersededEntries,
        config.stepPlanFor,
        config.reachableSkills,
        config.engagement,
        resolveHidden !== undefined,
        evaluate,
      ),
      'evaluate',
      'Evaluate every Injection trigger; produce activeInjections + metadata',
    )
    .addFunction(
      'Route',
      routeStage,
      'route',
      'Partition active injections into per-slot buckets (system-prompt / messages / tools)',
    )
    .addFunction(
      'Delta',
      deltaStage,
      'delta',
      'Per-slot delta vs last turn: what activated / deactivated / stayed',
    )
    .build();
}
