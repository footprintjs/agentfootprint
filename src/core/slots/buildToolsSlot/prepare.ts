import { buildSkipStepTool } from '../../../injection-engine/skillTools.js';
import type { ToolsSlotConfig } from './types.js';

/** Shared empty offer — an unarmed iteration, or the first call, never allocates. */
const EMPTY_OFFER: readonly string[] = Object.freeze([]);

export function prepareToolsSlot(config: ToolsSlotConfig) {
  const budgetCap = config.budgetCap ?? 2000;
  const staticTools = config.tools;
  const defaultHiddenSkillIds = config.unrestrictedSkills ? EMPTY_OFFER : undefined;
  const readSkillFor = config.readSkillFor;
  const toolProvider = config.toolProvider;
  const stepPlanFor = config.stepPlanFor;
  const toolClaimants = config.toolClaimants;
  const toolChoice = config.toolChoice;
  /** The framework's own `skip_step` instance, when any skill declares steps. */
  const frameworkSkipStep = toolClaimants
    ?.get(buildSkipStepTool().schema.name)
    ?.find((c) => c.channel === 'framework')?.tool;
  // The skip_step schema template — description is rebuilt per iteration
  // (it names the current step), everything else is static.
  const skipStepSchemaTemplate = stepPlanFor ? buildSkipStepTool().schema : undefined;
  return {
    budgetCap,
    staticTools,
    defaultHiddenSkillIds,
    readSkillFor,
    toolProvider,
    stepPlanFor,
    toolClaimants,
    toolChoice,
    frameworkSkipStep,
    skipStepSchemaTemplate,
  };
}

export type PreparedToolsSlot = ReturnType<typeof prepareToolsSlot>;
