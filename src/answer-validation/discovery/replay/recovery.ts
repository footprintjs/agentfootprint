import { ownData } from '../../../lib/boundedJson.js';
import { strategyName } from '../strategy.js';
import { knownAction, recoverable } from '../policy/recovery.js';
import type { FindingProofStep } from './types.js';
import type { FindingAction } from '../types.js';

type Facts = FindingProofStep['facts'];

export function admittedRecovery(facts: Facts, gap: unknown, first: boolean) {
  const {
    retry,
    recovery,
    strategyMode: mode,
    strategyOutcome: status,
    defaultRecovery: action,
  } = facts;
  const read = knownAction(recovery as FindingAction);
  if (retry !== read || (!read && recovery !== 'ask' && recovery !== 'stop')) return false;
  const expected = typeof gap === 'string' ? recoverable(gap) : undefined;
  if (read && (!first || recovery !== expected)) return false;
  // Older proofs never carried a strategy. Never infer a choice from a legacy action.
  if (Object.keys(facts).length === 2) return true;
  const labeled = Object.hasOwn(facts, 'strategyId') || Object.hasOwn(facts, 'strategyVersion');
  const names = ['retry', 'recovery', 'strategyMode', 'strategyOutcome', 'defaultRecovery'];
  if (labeled) names.push('strategyId', 'strategyVersion');
  if (
    !first ||
    !expected ||
    action !== expected ||
    Object.keys(ownData(facts, names)).length !== names.length ||
    (labeled && !(strategyName(facts.strategyId) && strategyName(facts.strategyVersion)))
  )
    return false;
  if (mode === 'builtin') return status === 'selected' && !labeled && read;
  if (mode !== 'auto' && mode !== 'override') return false;
  if (status === 'selected') return labeled;
  if (recovery !== 'stop') return false;
  if (status === 'error') return true;
  if (status === 'invalid') return labeled;
  if (labeled) return false;
  return mode === 'auto'
    ? status === 'ambiguous'
    : status === 'missing' || status === 'inapplicable';
}
