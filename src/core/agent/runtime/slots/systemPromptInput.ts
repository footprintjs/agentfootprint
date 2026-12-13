import type { ActiveInjection } from '../../../../injection-engine/types.js';
import type { AgentState } from '../../types.js';
import { withMemoryRecall } from '../../memoryRecallInjections.js';

/** Shared flat and grouped mount input for the system-prompt slot. */
export function systemPromptInput(
  parent: Readonly<Record<string, unknown>>,
  memoryIds: Parameters<typeof withMemoryRecall>[2],
  priorSystemSkillBodies: unknown,
) {
  return {
    userMessage: parent.userMessage as string | undefined,
    iteration: parent.iteration as number | undefined,
    // Seed committed the configured prompt. Runs without an override
    // preserve their earlier input shape.
    ...(parent.resolvedInstructions !== undefined && {
      instructions: parent.resolvedInstructions as string,
    }),
    ...(parent.resumeAppendedInstructions !== undefined && {
      resumeAppendedInstructions: parent.resumeAppendedInstructions as string,
    }),
    ...(parent.resolvedAppendedInstructions !== undefined && {
      appendedInstructions: parent.resolvedAppendedInstructions as string,
    }),
    ...(priorSystemSkillBodies !== undefined && {
      priorSystemSkillBodies,
      hiddenSkillIds: parent.hiddenSkillIds,
    }),
    activeInjections: withMemoryRecall(
      parent.activeInjections as readonly ActiveInjection[] | undefined,
      parent,
      memoryIds,
    ),
  };
}

/** Classic turns retain their previous prompt. Recompose once when an
 * explicit resume instruction changes, including its removal. */
export function resumeGuidanceChanged(
  state: Pick<AgentState, 'resumeAppendedInstructions' | 'systemPromptInjections'>,
): boolean {
  if (!('resumeAppendedInstructions' in state)) return false;
  const previous = state.systemPromptInjections?.find(
    (piece) => piece.source === 'base' && piece.sourceId === 'resumeAppendedInstructions',
  );
  return (previous?.rawContent ?? '') !== (state.resumeAppendedInstructions ?? '');
}
