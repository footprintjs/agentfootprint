/** Record only the source category on an existing comparison. Path and value stay where they were. */
import { candidateAt } from '../paths.js';
import type { AnswerValidationReport } from '../types.js';
import type { VerificationBinding } from '../verification/pin.js';

import { creditOf, periodOnly, type AdmittedCheck } from './comparison.js';
import { comparisonSource, displayField } from './origin.js';
export { comparisonSource, displayField, type SupportSource } from './origin.js';

export function labelSupport(
  rows: readonly AdmittedCheck[],
  candidate: unknown,
  bindings: readonly VerificationBinding[] | undefined,
  source: AnswerValidationReport['toolFieldSource'],
  requested?: AnswerValidationReport['requestedFacts'],
) {
  const measurements =
    requested && new Map(requested.items.map((item) => ['/' + item.field, item.checkIndex]));
  const slots = new Map(bindings?.map((slot) => [slot.id, slot]));
  return rows.map((row, index) => {
    if (
      row.disposition !== 'checked-pass' ||
      row.id.startsWith('agent:') ||
      periodOnly(row.id, undefined)
    )
      return row;
    if (!row.path || !displayField(row.path) || creditOf(row, row.path) !== 'support') return row;
    // A period or shape check may share the field path. Only the declared
    // comparison can explain the requested value, even if its source is masked later.
    if (measurements?.has(row.path) && measurements.get(row.path) !== index) return row;
    const value = candidateAt(candidate, row.path);
    if (value == null || value === 'unknown' || typeof value === 'object') return row;
    const slot = slots.get(row.id);
    if (slot && (slot.toolOnly || slot.path !== row.path)) return row;
    const via = slot && source ? comparisonSource(source, row.reason, row.id) : 'application';
    return via ? Object.freeze({ ...row, supportSource: via }) : row;
  });
}
