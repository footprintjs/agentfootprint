import type { TypedScope } from 'footprintjs';
import type { ActiveInjection } from '../types.js';
import type { ActiveBySlot, InjectionEngineState, RoutedInjection } from './types.js';

/** Partition active injections by the slot(s) each contributes to. Mirrors
 *  the slot subflows' own filters so this view matches what they compose.
 *  Pure — exported for unit tests + reuse (e.g. the lens). */
export function routeActiveInjections(active: readonly ActiveInjection[]): ActiveBySlot {
  const systemPrompt: RoutedInjection[] = [];
  const messages: RoutedInjection[] = [];
  const tools: RoutedInjection[] = [];

  for (const inj of active) {
    const entry: RoutedInjection = {
      id: inj.id,
      source: inj.flavor,
      reason: inj.description ?? `${inj.flavor} '${inj.id}' active`,
    };
    // system-prompt: has prompt content AND not a tool-only Skill
    // (mirrors buildSystemPromptSlot's Block C suppression).
    if (
      inj.inject.systemPrompt &&
      inj.inject.systemPrompt.length > 0 &&
      !(inj.flavor === 'skill' && inj.surfaceMode === 'tool-only')
    ) {
      systemPrompt.push(entry);
    }
    if (inj.inject.messages && inj.inject.messages.length > 0) messages.push(entry);
    if (inj.inject.tools && inj.inject.tools.length > 0) tools.push(entry);
  }

  return { systemPrompt, messages, tools };
}

export function routeStage(scope: TypedScope<InjectionEngineState>): void {
  const active =
    (scope.$getValue('activeInjections') as readonly ActiveInjection[] | undefined) ?? [];
  scope.$setValue('activeByslot', routeActiveInjections(active));
}
