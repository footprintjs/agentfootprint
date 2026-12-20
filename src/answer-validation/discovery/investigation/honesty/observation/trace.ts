import type { InvestigationTrace } from '../../types.js';
import type { FindingField } from '../../../types.js';

export function traceFor(
  field: FindingField,
  hypothesis: InvestigationTrace['hypothesis'],
  updated: boolean,
): InvestigationTrace {
  const settled = field.status === 'found' || field.status === 'absent-in-scope';
  const clarify =
    field.reason === 'confirm-request' ||
    field.reason === 'ambiguous-identity' ||
    field.recoveryDecision?.recovery === 'ask';
  return Object.freeze({
    version: 1,
    context: 'active',
    hypothesis,
    evidence:
      field.status === 'found'
        ? 'match'
        : field.status === 'absent-in-scope'
        ? 'scoped-absence'
        : field.status === 'partial' ||
          field.reason === 'unchecked-scope' ||
          field.reason === 'no-verified-match' ||
          field.reason === 'incomplete-coverage'
        ? 'incomplete'
        : 'unavailable',
    correction: settled ? (updated ? 'updated' : 'preserved') : clarify ? 'clarify' : 'unresolved',
  });
}
