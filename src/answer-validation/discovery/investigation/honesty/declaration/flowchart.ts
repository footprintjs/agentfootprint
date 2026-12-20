import { flowChart } from 'footprintjs';
import type { FindingDraft } from '../../types.js';

// Record only the admitted claim. The private pin and candidate ID stay in the session.
export function declaration(claim: FindingDraft['claim']) {
  return flowChart(
    'Record proposed claim',
    (s) => {
      s.$setValue('claim', claim);
      return claim;
    },
    'declare',
  ).build();
}
