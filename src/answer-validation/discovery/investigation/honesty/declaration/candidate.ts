import { ownData, copyJson } from '../../../../../lib/boundedJson.js';
import { named } from '../../../policy/contract.js';
import type { FindingDraft } from '../../types.js';
import type { FindingProofPin } from '../../../replay/types.js';

export function candidate(raw: FindingDraft, pin: FindingProofPin) {
  const value = copyJson(raw, 8192, true, 2) as FindingDraft;
  ownData(value, ['factId', 'runId', 'revision', 'candidate', 'claim']);
  return value.factId === pin.factId &&
    value.runId === pin.runId &&
    value.revision === pin.revision &&
    named(value.candidate) &&
    ['present', 'absent', 'unknown'].includes(value.claim)
    ? value
    : undefined;
}
