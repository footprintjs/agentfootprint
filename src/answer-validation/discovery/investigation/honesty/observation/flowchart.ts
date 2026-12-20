import { flowChart } from 'footprintjs';
import type { InvestigationTrace } from '../../types.js';

// The caller reopened a pinned proof and rechecked access. This mount cannot dispatch.
export function observation(evidence: InvestigationTrace['evidence']) {
  return flowChart(
    'Record scoped evidence',
    (s) => {
      s.$setValue('evidence', evidence);
      return evidence;
    },
    'observe',
  ).build();
}
