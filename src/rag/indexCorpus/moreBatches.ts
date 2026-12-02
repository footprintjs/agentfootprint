import type { TypedScope } from 'footprintjs';
import { decide } from 'footprintjs';
import type { IndexState } from './state.js';

export function moreBatches(scope: TypedScope<IndexState>) {
  return decide(
    scope,
    [
      {
        when: (s) => (s.pendingBatches ?? []).length > 0,
        then: 'more-batches',
        label: 'batches remain — take another window',
      },
    ],
    'batches-done',
  );
}
