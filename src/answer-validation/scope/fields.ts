/** Record only the source category on an existing comparison. Path and value stay where they were. */
import { candidateAt } from '../paths.js';
import type { AnswerCheck, AnswerValidationReport } from '../types.js';
import type { VerificationBinding } from '../verification/pin.js';

/** @inline */
export type SupportSource =
  | 'application'
  | 'served'
  | 'served-rewrite'
  | 'target'
  | 'host-read'
  | 'parent-read';

export function displayField(path: unknown): string | undefined {
  if (typeof path !== 'string' || !/^\/[A-Za-z][A-Za-z0-9_-]{0,47}$/u.test(path)) return;
  const field = path.slice(1);
  if (/^(?:redacted|withheld|unknown|constructor|prototype)$/iu.test(field)) return;
  return field;
}

// Classify an enrolled comparison the same way on delivery and on replay.
// Source labels alone do not prove that a comparison took place.
export function comparisonSource(
  source: unknown,
  reason: unknown,
  id: string,
): SupportSource | undefined {
  if (source === 'host-read' || source === 'parent-read')
    return reason === 'matches-read' ? source : undefined;
  if (source !== 'served') return;
  if (reason === 'matches-served') return 'served';
  if (reason === 'matches-rewrite') return 'served-rewrite';
  if (reason === 'matches-target' && id.startsWith('target-answer:')) return 'target';
  return;
}

export function labelSupport(
  rows: readonly AnswerCheck[],
  candidate: unknown,
  bindings: readonly VerificationBinding[] | undefined,
  source: AnswerValidationReport['toolFieldSource'],
  requested?: AnswerValidationReport['requestedFacts'],
) {
  const measurements =
    requested && new Map(requested.items.map((item) => ['/' + item.field, item.checkIndex]));
  const slots = new Map(bindings?.map((slot) => [slot.id, slot]));
  return rows.map((row, index) => {
    if (row.disposition !== 'checked-pass' || row.id.startsWith('agent:')) return row;
    if (!row.path || !displayField(row.path)) return row;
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
