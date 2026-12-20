import {
  findEvidence,
  type FindingHost,
  type FindingPlan,
  type FindingRead,
  type FindingReceipt,
  type RecoveryStrategy,
  type SavedFindingProof,
} from '../../../src/index.js';
import { empty, finder, paired, read } from './policy/fixture.js';
import { walk } from './replay/fixture.js';

export type Strategy = RecoveryStrategy;
export const plugin: Strategy = {
  id: 'regional',
  version: '1',
  priority: 10,
  matches: ({ assessment }) => assessment.recovery === 'next-scope',
  choose: () => ({ action: 'next-scope', scope: 'north' }),
};
export const pin = { factId: paired.id, strategy: plugin.id, version: plugin.version };
const scopes = [...paired.scopes, 'north'];
export const fact = { ...paired, scopes, maxAgeMs: 60_000 };
export const source = { ...finder, scopes };

export function setup(
  registry: readonly Strategy[],
  overrides: Partial<FindingPlan> = {},
  first: Partial<FindingReceipt> = {},
) {
  const calls: FindingRead[] = [];
  const plan: FindingPlan = {
    requests: [fact],
    finders: [source],
    budget: { reads: 5, cost: 5, deadlineMs: Date.now() + 60_000 },
    recovery: ['next-scope'],
    ...overrides,
  };
  const host: FindingHost = {
    recoveryStrategies: registry,
    authorize: ({ scope, action, request }) => ({
      effects: 'read',
      revision: request.revision,
      inputId: action === 'retry-same-scope' || action === 'initial' ? scope : action + '/' + scope,
      cost: 1,
    }),
    canUse: () => true,
    async dispatch(attempt, { inputId }) {
      calls.push(attempt);
      const resultId = 'private-result-' + calls.length;
      const initial = attempt.action === 'initial';
      return {
        inputId,
        resultId,
        receipt: {
          ...(initial ? empty : read),
          scope: attempt.scope,
          requestId: attempt.request.id,
          occurrence: resultId,
          observedAt: Date.now(),
          ...(initial && first),
        },
      };
    },
  };
  return { calls, plan, host, run: (signal?: AbortSignal) => findEvidence(plan, host, signal) };
}

export async function recovery({ pin, record }: SavedFindingProof) {
  const steps = await walk({ pin, read: () => record, authorize: () => true });
  return steps.find((step) => step.stage === 'recover' && step.commitIdx === 6)?.facts;
}
