import type { FindingAction } from '../../types.js';
import type { InvestigationTest } from '../types.js';

// Predictions are set before the approved follow-up. No inference from an
// action name that a read actually ran. The finder verifies the receipt.
const tests: Record<FindingAction, InvestigationTest> = {
  'next-scope': { hypothesis: 'scope-gap', predicts: 'another-match' },
  'resolve-identity': { hypothesis: 'identity-gap', predicts: 'bound-identity' },
  'find-inputs': { hypothesis: 'measurement-gap', predicts: 'usable-observation' },
  'read-missing-portion': { hypothesis: 'scope-gap', predicts: 'usable-observation' },
  'retry-same-scope': { hypothesis: 'none', predicts: 'usable-observation' },
  refresh: { hypothesis: 'none', predicts: 'usable-observation' },
};
export function testFor(action: FindingAction) {
  return Object.freeze({ ...tests[action] });
}
