import type { TypedScope } from 'footprintjs';
import {
  EMPTY_ACTIVE_BY_SLOT,
  type ActiveBySlot,
  type InjectionEngineArgs,
  type InjectionEngineState,
  type RoutedInjection,
  type SlotDelta,
  type SlotDeltaEntry,
} from './types.js';

/** Diff this turn's per-slot buckets against last turn's (carried via the
 *  mount mappers as `priorActiveByslot`). Turn 1 / unwired → all "added". */
export function deltaStage(scope: TypedScope<InjectionEngineState>): void {
  const current =
    (scope.$getValue('activeByslot') as ActiveBySlot | undefined) ?? EMPTY_ACTIVE_BY_SLOT;
  const prior = scope.$getArgs<InjectionEngineArgs>().priorActiveByslot ?? EMPTY_ACTIVE_BY_SLOT;
  scope.$setValue('slotDelta', diffActiveBySlot(prior, current));
}

/** Diff two per-slot snapshots into a per-slot delta. Pure — exported for
 *  unit tests + reuse. */
export function diffActiveBySlot(prior: ActiveBySlot, current: ActiveBySlot): SlotDelta {
  return {
    systemPrompt: diffSlot(prior.systemPrompt, current.systemPrompt),
    messages: diffSlot(prior.messages, current.messages),
    tools: diffSlot(prior.tools, current.tools),
  };
}

/** added = now-not-before, removed = before-not-now, kept = both. */
function diffSlot(
  prior: readonly RoutedInjection[],
  current: readonly RoutedInjection[],
): SlotDeltaEntry {
  const priorIds = new Set(prior.map((e) => e.id));
  const currentIds = new Set(current.map((e) => e.id));
  return {
    added: [...currentIds].filter((id) => !priorIds.has(id)),
    removed: [...priorIds].filter((id) => !currentIds.has(id)),
    kept: [...currentIds].filter((id) => priorIds.has(id)),
  };
}
