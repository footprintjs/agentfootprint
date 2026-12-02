import type { TypedScope } from 'footprintjs';
import type { IndexState } from './state.js';

export function takeWindow(maxBatches: number) {
  return (scope: TypedScope<IndexState>) => {
    const pending = scope.pendingBatches ?? [];
    scope.window = pending.slice(0, maxBatches);
    scope.pendingBatches = pending.slice(maxBatches);
  };
}
