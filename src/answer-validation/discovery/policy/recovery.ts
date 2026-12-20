import type { FindingAction } from '../types.js';

// Both live selection and proof admission use the same finite gap/action relation.
const actions = new Map<string, FindingAction>([
  ['unchecked-scope', 'next-scope'],
  ['unresolved-identity', 'resolve-identity'],
  ['transient-failure', 'retry-same-scope'],
  ['stale-reading', 'refresh'],
  ['missing-calculation-inputs', 'find-inputs'],
  ['incomplete-coverage', 'read-missing-portion'],
]);
export const recoverable = (gap: string) => actions.get(gap);
const registered = new Set(actions.values());
export const knownAction = (action: FindingAction) => registered.has(action);
