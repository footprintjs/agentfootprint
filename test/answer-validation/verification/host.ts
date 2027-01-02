import {
  executeAnswerValidation,
  resolveAnswerValidation,
} from '../../../src/answer-validation/validate.js';
import type {
  VerificationSetup,
  Decision,
  Verifier,
} from '../../../src/answer-validation/verification/index.js';
import { routeVerification } from '../../../src/answer-validation/verification/index.js';
import type { ArtifactStore } from '../../../src/artifacts/types.js';

export const scope = { conversationId: 'snapshot' };
export const kind = 'dataset/rows';
export const answer = '{"data":{"~a/b":8}}';
export const selected = { kind: 'value', scope: 'selected', contract: 'v1' };
export const row = { ...selected, id: 'count', path: '/data/~0a~1b' };
export const route = { ...selected, task: 'report', verifier: 'numbers@1', timeoutMs: 500 };
export const evidence = { occurrence: 'call7', revision: 'rev-A', data: { count: 8 } };
export const pass: Decision = { disposition: 'checked-pass', reason: 'match' };
export const plugin: Verifier = {
  key: 'numbers@1',
  shows: 'support',
  reasons: ['match', 'mismatch'],
  compare: () => pass,
};
export function setup(overrides: Partial<VerificationSetup> = {}): VerificationSetup {
  return {
    task: 'report',
    revision: evidence.revision,
    obligations: [row],
    routes: [route],
    verifiers: [plugin],
    allowed: (_, id) => id === undefined || id === evidence.occurrence,
    read: () => evidence,
    admit(input, decision) {
      const count = (input.evidence.data as { count: number }).count;
      return (input.value === count) === (decision.disposition === 'checked-pass');
    },
    ...overrides,
  };
}
export const execute = (
  changes: Partial<VerificationSetup> = {},
  store?: ArtifactStore,
  signal?: AbortSignal,
  raw = answer,
) =>
  executeAnswerValidation(
    raw,
    { parse: (value) => value },
    resolveAnswerValidation(routeVerification(setup(changes))),
    store,
    scope,
    signal,
  );
