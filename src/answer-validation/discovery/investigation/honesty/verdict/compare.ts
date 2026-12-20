import type { FindingDraft, FindingReview, InvestigationTrace } from '../../types.js';
import type { FindingField } from '../../../types.js';

export type Outcome = Awaited<ReturnType<FindingReview['check']>>;
export const withheld = (): Outcome => ({ route: 'withheld' });

const rules = {
  match: ['present', 'match-recorded'],
  'scoped-absence': ['absent', 'complete-negative'],
  incomplete: ['unknown', 'incomplete-coverage'],
  unavailable: ['unknown', 'incomplete-coverage'],
} as const satisfies Record<
  InvestigationTrace['evidence'],
  readonly [FindingDraft['claim'], Outcome['note']]
>;

export function compare(evidence: InvestigationTrace['evidence'], claim: FindingDraft['claim']) {
  const [expected, note] = rules[evidence];
  return { agrees: claim === expected, settled: expected !== 'unknown', note } as const;
}

const revisitRole: Partial<Record<FindingField['reason'], Outcome['revisit']>> = {
  'invalid-request': 'goal',
  'confirm-request': 'goal',
  'missing-finder': 'goal',
  'ambiguous-finder': 'goal',
  'ambiguous-identity': 'target',
  'unresolved-identity': 'target',
  'wrong-record': 'target',
  'unchecked-scope': 'coverage',
  'no-verified-match': 'coverage',
  'incomplete-coverage': 'coverage',
};
export function revisit(reason: FindingField['reason']) {
  return revisitRole[reason] ?? 'result';
}
