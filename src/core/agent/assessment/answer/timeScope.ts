import { copyJson, readOwnList } from '../../../../lib/boundedJson.js';
import { readCallOccurrenceKey } from '../../../../lib/callOccurrence.js';
import { isPlaceholder } from '../../../../redaction/marker.js';
import type { TimeClaimDecision } from '../../../../time/claim.js';
import {
  isTimeClaimCallId,
  isTimeClaimId,
  timeClaimLine,
  timeClaimRepair,
} from '../../../../time/claimLine.js';
import { compareInstants, instantOf } from '../../../../time/instant.js';
import { covers, isTimeRange } from '../../../../time/range.js';
import { fire, type Gathered } from '../gathered.js';
import { statePointer } from '../pointer.js';
import type { RetainedReasonState } from '../reasonDetails.js';
import { isRecord } from '../recordValues.js';

const ranges = ['asked', 'read', 'held', 'claimed', 'samples'] as const;
const fields = new Set([
  'id',
  'status',
  'reason',
  'toolCallId',
  'callOccurrenceKey',
  'line',
  'repair',
  ...ranges,
]);
const reasons: Record<TimeClaimDecision['status'], readonly string[]> = {
  supported: ['scope-supported'],
  overclaim: ['read-too-short', 'not-held', 'partly-held', 'sample-gap'],
  'not-checked': [
    'call-unavailable',
    'ambiguous-call',
    'permission-denied',
    'request-unavailable',
    'read-unavailable',
    'period-undeclared',
    'ambiguous-period',
    'retention-unknown',
    'samples-unavailable',
    'claim-unrecognized',
    'claim-absent',
    'invalid-claim',
    'schema-rejected',
    'evidence-unavailable',
    'protected',
  ],
};

/** Read detached decisions only. A stored line must be reproducible from the retained facts. */
function decision(raw: unknown, served: boolean): TimeClaimDecision | undefined {
  const row = copyJson(raw, 4096, true, 2);
  if (!isRecord(row) || Object.keys(row).some((key) => !fields.has(key))) return;
  const { id, status, reason, toolCallId, repair, line } = row;
  if (!isTimeClaimId(id) || (served && isPlaceholder(id))) return;
  if (status !== 'supported' && status !== 'overclaim' && status !== 'not-checked') return;
  if (typeof reason !== 'string' || !reasons[status].includes(reason)) return;
  const occurrence = readCallOccurrenceKey(row);
  if (occurrence === null || (occurrence === undefined) !== (toolCallId === undefined)) return;
  if (
    (reason === 'protected' || reason === 'permission-denied') &&
    (toolCallId !== undefined || ranges.some((key) => row[key] !== undefined))
  )
    return;
  if (
    toolCallId !== undefined &&
    (!isTimeClaimCallId(toolCallId) || (served && isPlaceholder(toolCallId)))
  )
    return;
  for (const field of ranges) {
    if (row[field] !== undefined && !isTimeRange(row[field])) return;
  }
  if (
    repair !== undefined &&
    repair !== 'repaired' &&
    repair !== 'removed' &&
    repair !== 'unresolved' &&
    repair !== 'unconfirmed'
  )
    return;
  if (line !== undefined && (typeof line !== 'string' || line.length > 512)) return;
  const checked: TimeClaimDecision = { ...row, id, status, reason };
  if (status !== 'not-checked' && !consistent(checked)) return;
  return line === timeClaimLine(checked) ? checked : undefined;
}

/** Display text alone cannot detect an altered claim. Check all retained bounds. */
function consistent(row: TimeClaimDecision): boolean {
  const { toolCallId, asked, read, claimed, held, samples, reason } = row;
  if (!toolCallId || !asked || !read || !claimed) return false;
  if (!covers(read, claimed)) return reason === 'read-too-short';
  if (held && !covers(held, claimed)) return reason === 'partly-held' || reason === 'not-held';
  if (samples && !covers(samples, claimed)) return reason === 'sample-gap';
  return row.status === 'supported' && held !== undefined;
}

function decisions(
  entries: readonly unknown[],
  served: boolean,
): readonly TimeClaimDecision[] | undefined {
  const first = decision(entries[0], served);
  if (!first || first.repair !== undefined) return;
  if (entries.length === 1) return [first];
  const last = decision(entries[1], served);
  if (!last || last.id !== first.id || last.repair !== timeClaimRepair(first, last)) return;
  return [first, last];
}

/** Keep the first decision for review. Only the answer that stands can fire a reason. */
export function readTimeScope(
  state: Readonly<Record<string, unknown>>,
  gathered: Gathered,
  served: boolean,
  retain: RetainedReasonState,
): void {
  if (!('timeScope' in state)) return;
  let rows: readonly TimeClaimDecision[] | undefined;
  try {
    const raw: unknown = Object.getOwnPropertyDescriptor(state, 'timeScope')?.value;
    if (raw === undefined) return;
    const held = retain('timeScope', raw);
    const list = readOwnList(held, 2);
    if (!list || list.unread || !list.entries.length) return;
    rows = decisions(list.entries, served || held !== raw);
    if (!rows) {
      // A retained status without consistent bounds cannot support Known, even
      // alongside an independent validator pass. Keep the witness, not the values.
      const last = list.entries.at(-1);
      const status: unknown =
        isRecord(last) && Object.getOwnPropertyDescriptor(last, 'status')?.value;
      if (status === 'supported' || status === 'overclaim' || status === 'not-checked')
        fire(
          gathered,
          'claim-unsettled',
          statePointer('timeScope', list.entries.length - 1, 'status'),
        );
      return;
    }
  } catch {
    // A malformed receipt cannot supply a finding or a line.
    return;
  }
  gathered.timeScope = rows;
  const final = rows.at(-1);
  if (!final) return;
  const { asked, samples, status } = final;
  // A scoped answer can agree with the samples and still leave the question partly open.
  if (asked && samples && !covers(samples, asked)) {
    const start = instantOf(samples.from, 'strict');
    const wanted = instantOf(asked.from, 'strict');
    const edge = start && wanted && compareInstants(start, wanted) > 0 ? 'from' : 'to';
    fire(gathered, 'coverage-gap', statePointer('timeScope', rows.length - 1, 'samples', edge));
  }
  if (status === 'supported') return;
  fire(
    gathered,
    status === 'overclaim' ? 'unsupported-claim' : 'claim-unsettled',
    statePointer('timeScope', rows.length - 1, 'status'),
  );
}
