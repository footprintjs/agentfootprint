import { findEvidence } from '../../../../src/answer-validation/discovery/index.js';
import type {
  FindingHost,
  FindingPlan,
} from '../../../../src/answer-validation/discovery/types.js';
import type {
  FindingProofHost,
  FindingProofStep,
} from '../../../../src/answer-validation/discovery/replay/types.js';
import { readFindingProof } from '../../../../src/answer-validation/discovery/replay/read.js';
import { paired, read, finder, request } from '../policy/fixture.js';

type Mode =
  | 'direct'
  | 'recovered'
  | 'denied'
  | 'transient'
  | 'empty'
  | 'unplanned'
  | 'identity'
  | 'stale'
  | 'failed'
  | 'incomplete'
  | 'conflict'
  | 'invalid-counts'
  | 'dispatch-stop';

export async function run(mode: Mode) {
  const fact = ['recovered', 'denied'].includes(mode) ? paired : request;
  const plan: FindingPlan = {
    requests: [{ ...fact, maxAgeMs: 60_000 }],
    finders: mode === 'unplanned' ? [] : [{ ...finder, scopes: fact.scopes }],
    budget: { reads: 2, cost: 2, deadlineMs: Date.now() + 60_000 },
    recovery: ['next-scope', 'retry-same-scope'],
  };
  let calls = 0;
  const host: FindingHost = {
    authorize({ scope }) {
      if (mode === 'denied' && scope === 'west') return;
      return { effects: 'read', revision: fact.revision, inputId: 'private-' + scope, cost: 1 };
    },
    async dispatch({ scope }, { inputId }) {
      calls++;
      if (mode === 'dispatch-stop') throw Error('private driver detail');
      const resultId = 'private-result-' + calls;
      const empty = mode === 'empty' || (fact === paired && calls === 1);
      const failed = mode === 'transient' && calls === 1;
      return {
        inputId,
        resultId,
        receipt: {
          ...read,
          scope,
          occurrence: resultId,
          observedAt: Date.now(),
          ...(mode === 'identity' && { identity: 'ambiguous' as const }),
          ...(mode === 'failed' && { outcome: 'failed' as const }),
          ...(mode === 'stale' && { observedAt: Date.now() - 90_000 }),
          ...(mode === 'conflict' && { conflict: true }),
          ...(mode === 'invalid-counts' && { matches: 1000 }),
          ...(mode === 'incomplete' && { matches: 0, usable: 0, gaps: true }),
          ...(empty && { matches: 0, usable: 0 }),
          ...(failed && { outcome: 'failed' as const, transient: true }),
        },
      };
    },
    canUse: () => true,
  };
  const report = await findEvidence(plan, host);
  const proof = report.proofs[0];
  if (!proof) throw Error('Missing proof for ' + mode);
  const reader: FindingProofHost = {
    pin: JSON.parse(JSON.stringify(proof.pin)),
    read: () => proof.record,
    authorize: () => true,
  };
  return { proof, reader, report, calls: () => calls };
}

export async function walk(reader: FindingProofHost) {
  const steps = new Map<string, FindingProofStep>();
  const queue = ['answer'];
  while (queue.length && steps.size < 19) {
    const step = queue.shift()!;
    if (steps.has(step)) continue;
    const result = await readFindingProof(reader, step);
    if (result.status !== 'recorded') throw Error('Broken link');
    steps.set(result.id, result);
    for (const parent of result.parents) queue.push(parent.step);
  }
  return [...steps.values()];
}
