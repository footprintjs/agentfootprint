/** Private, same-request mask for the findings projection. The instruction
 * spends one model call. A disputed spelling can outlive that call.
 */
import { copyJson, ownData } from '../../../lib/boundedJson.js';
import { sha256Hex } from '../../../lib/sha256.js';
import { stableJson } from '../../../lib/stableJson.js';
import type { EvidenceRecoveryCheckpoint } from '../../runCheckpointTypes.js';
import type { AgentState } from '../types.js';
import { MAX_REPORTED_VALUES, MAX_VALUE_CHARS } from '../evidence/limits.js';
import { revisionFilter, timeOnlyRevision } from './revision.js';

type Review = NonNullable<EvidenceRecoveryCheckpoint['findingsReview']>;

// Detect accidental edits and mixed recordings. This private consistency
// check grants no authority. Checkpoint storage must remain trusted.
function binding(runId: string, ledger: unknown, mask: unknown) {
  const rows = copyJson(ledger ?? [], 8_388_608, false);
  const text = stableJson([runId, rows, mask]);
  if (!text) throw new TypeError('Unreadable findings review.');
  return sha256Hex(text);
}

export function checkpointReview(state: Partial<AgentState>, runId?: string): Review | undefined {
  const carrier = state.evidenceUnsupported;
  if (!runId || state.findingsLayout === undefined || !carrier || timeOnlyRevision(carrier))
    return undefined;
  try {
    // Keep only complete flags from the same bounded reader used by the wire.
    // Never copy the rejected answer, code, conclusions or tool data here.
    revisionFilter({ unsupported: carrier });
    const mask = {
      candidates: carrier.candidates,
      lookedUp: carrier.lookedUp,
      values: carrier.values.map(({ value, shape }) => ({ value, shape })),
    };
    return { binding: binding(runId, state.findingsLedger, mask), ...mask };
  } catch {
    return undefined;
  }
}

/** An old checkpoint may omit the flags. A present but malformed, foreign
 * or detached mask must not silently switch the active lexical review. */
export function validCheckpointReview(
  recovery: EvidenceRecoveryCheckpoint,
  runId: string,
  ledger: unknown,
): boolean {
  if (!('findingsReview' in recovery)) return true;
  try {
    const slot = Object.getOwnPropertyDescriptor(recovery, 'findingsReview');
    if (!slot?.enumerable || !('value' in slot)) return false;
    const record = ownData(slot.value, ['binding', 'candidates', 'lookedUp', 'values']);
    const { candidates, lookedUp } = record;
    const values = copyJson(record.values, 65_536, false);
    if (
      !Array.isArray(values) ||
      values.length === 0 ||
      values.length >= MAX_REPORTED_VALUES ||
      typeof candidates !== 'number' ||
      !Number.isSafeInteger(candidates) ||
      typeof lookedUp !== 'number' ||
      !Number.isSafeInteger(lookedUp) ||
      candidates < lookedUp ||
      lookedUp < values.length
    )
      return false;
    for (const entry of values) {
      const { value, shape } = ownData(entry, ['value', 'shape']);
      if (
        typeof value !== 'string' ||
        value.length > MAX_VALUE_CHARS ||
        typeof shape !== 'string' ||
        !shape
      )
        return false;
    }
    revisionFilter({ unsupported: { values } });
    return record.binding === binding(runId, ledger, { candidates, lookedUp, values });
  } catch {
    return false;
  }
}

export function restoredReview(
  recovery: EvidenceRecoveryCheckpoint,
): AgentState['evidenceUnsupported'] {
  const review = recovery.findingsReview;
  if (review)
    return { values: review.values, candidates: review.candidates, lookedUp: review.lookedUp };
  // A masked or consumed instruction in an older checkpoint cannot identify the
  // disputed values. An empty carrier without timeOnly withholds all notes.
  return { values: [], candidates: 0, lookedUp: 0 };
}
