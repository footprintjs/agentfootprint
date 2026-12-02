import type { TypedScope } from 'footprintjs';
import type { IndexState } from './state.js';

export function tallyWindow(scope: TypedScope<IndexState>) {
  // Counted from what the batches actually WROTE, never from what the
  // plan intended: a report that says "embedded 3" because three were
  // queued cannot be trusted about the one number anybody checks.
  //
  // A fan-out branch's slot holds that branch's final STATE, so the
  // count comes off `written` — the field the branch sets after the
  // store call returned.
  const written = (scope.batchResults ?? []).reduce<number>((total, result) => {
    const n = (result as { written?: unknown } | undefined)?.written;
    return total + (typeof n === 'number' ? n : 0);
  }, 0);
  scope.embeddedCount = (scope.embeddedCount ?? 0) + written;
}
