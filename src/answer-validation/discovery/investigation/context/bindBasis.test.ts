import { it, expect } from 'vitest';
import { bindBasis } from './bindBasis.js';
import { request } from '../../../../../test/answer-validation/discovery/policy/fixture.js';
import type { InvestigationBasis, InvestigationSource } from '../types.js';

const source = (
  kind: InvestigationSource['kind'],
  role: InvestigationSource['role'],
  id: string,
) => ({ kind, role, id, occurrence: id, active: true, supplied: true });
const sources = [
  source('user', 'goal', 'g'),
  source('history', 'target', 't'),
  source('policy', 'coverage', 'c'),
];
const input: InvestigationBasis = {
  factId: request.id,
  revision: request.revision,
  call: 'call',
  sources,
};
it('allows leads from results, notes and assumptions without treating them as coverage', () => {
  for (const kind of ['result', 'note', 'assumption'] as const) {
    const lead = source(kind, 'lead', 'lead');
    expect(bindBasis(request, { ...input, sources: [...sources, lead] })).toBeDefined();
    expect(
      bindBasis(request, { ...input, sources: [...sources, { ...lead, role: 'coverage' }] }),
    ).toBeUndefined();
  }
});
it('refuses conflicting target occurrences and malformed proposals', () => {
  expect(
    bindBasis(request, { ...input, sources: [...sources, source('result', 'target', 'other')] }),
  ).toBeUndefined();
  expect(
    bindBasis(request, { ...input, proposal: null } as unknown as InvestigationBasis),
  ).toBeUndefined();
});
