import type { OmissionCheck } from '../../honesty/sourceOmission.js';
import type { RetainedReasonState } from '../reasonDetails.js';
import { readSourceConsultation } from './sourceConsultation.js';
import { fire, type Gathered } from '../gathered.js';
import { readIntegrityRows } from '../integrityReasons.js';

/** Apply the committed choice findings and the other legacy integrity rows in recorded order. */
export function readIntegrityFindings(state: Readonly<Record<string, unknown>>, g: Gathered) {
  const integrity = readIntegrityRows(state);
  for (const { reason, at } of integrity.fired) fire(g, reason, at);
  return integrity;
}

/** A pause asks for input before the answer can owe a source consultation. */
export function readConsultation(
  recorded: Readonly<Record<string, unknown>>,
  g: Gathered,
  retain: RetainedReasonState,
  checkOmission?: OmissionCheck,
) {
  if (g.fired.has('asked') || g.fired.has('argument-asked')) return undefined;
  return readSourceConsultation(recorded, g, retain, checkOmission);
}
