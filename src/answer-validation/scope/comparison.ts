import type { RequestedFacts } from '../requestedFacts/types.js';
import { ownData } from '../../lib/boundedJson.js';
import { isPlaceholder } from '../../redaction/marker.js';
import { candidateAt } from '../paths.js';
import type { AnswerCheck, AnswerToolCallsView } from '../types.js';
import type { VerificationBinding } from '../verification/pin.js';
import { comparisonSource } from './origin.js';

type Meaning = 'support' | 'no-disagreement';

/** The host owns the comparison. A call must have succeeded exactly once
 * in this run. An artifact must have resolved in this validation. The
 * existence and contents of a named application record are host assertions.
 * Set whole only when the check compared every descendant of a container. */
export type ComparedWith = {
  readonly shows: Meaning;
  readonly whole?: true;
} & ({ readonly call: string } | { readonly record: string } | { readonly artifact: string });

/** Retain the role of the evidence without copying its contents or identifier. */
export interface ComparisonReceipt {
  readonly basis: 'call' | 'artifact' | 'record' | 'field' | 'verifier';
  readonly shows: Meaning;
  readonly whole?: true;
}

export type AdmittedCheck = AnswerCheck & { readonly comparison?: ComparisonReceipt };

export function admitComparison(
  raw: unknown,
  slot: VerificationBinding | undefined,
  source: unknown,
  row: { id: string; path?: string; reason?: string },
  calls: AnswerToolCallsView,
  resolved: ReadonlySet<string>,
): ComparisonReceipt | undefined {
  if (slot) {
    if (raw !== undefined) throw new Error('A routed check cannot replace its evidence.');
    if (slot.toolOnly || slot.path !== row.path) return;
    if (source && comparisonSource(source, row.reason, row.id))
      return Object.freeze({ basis: 'field', shows: 'support' });
    if (!slot.shows) return;
    return Object.freeze({
      basis: 'verifier',
      shows: slot.shows,
      ...(slot.whole && { whole: true as const }),
    });
  }
  if (raw === undefined) return;
  const record = ownData(raw, ['shows', 'whole', 'call', 'record', 'artifact']);
  const { shows, whole } = record;
  const [basis, extra] = (['call', 'record', 'artifact'] as const).filter((k) =>
    Object.hasOwn(record, k),
  );
  const ref = record[basis];
  if (
    !basis ||
    extra ||
    !row.path ||
    !validPath(row.path) ||
    typeof ref !== 'string' ||
    ref.length > 256 ||
    !ref.trim() ||
    isPlaceholder(ref) ||
    (shows !== 'support' && shows !== 'no-disagreement') ||
    (whole !== undefined && whole !== true)
  )
    throw new Error('Invalid comparison.');
  if (basis === 'artifact' && !resolved.has(ref)) throw new Error('Unresolved artifact.');
  if (basis === 'call') {
    const matches = calls.calls.filter((c) => c.callId === ref);
    if (!calls.complete || matches.length !== 1 || matches[0].outcome !== 'ok')
      throw new Error('Unresolved call.');
  }
  return Object.freeze({ basis, shows, ...(whole === true && { whole: true as const }) });
}

function validPath(path: string) {
  return path.length <= 256 && path.startsWith('/') && !/~(?![01])/u.test(path);
}

/** The same decision for a fresh row and a retained one. A comparison of
 * a container owes the whole subtree. Never infer that from the pointer. */
function field(input: unknown, key: string): unknown {
  if (!input || typeof input !== 'object') return;
  return Object.getOwnPropertyDescriptor(input, key)?.value;
}
export function creditOf(
  row: AdmittedCheck | undefined,
  path: string,
  container = false,
): Meaning | undefined {
  const id = field(row, 'id'),
    pointer = field(row, 'path');
  if (
    typeof id !== 'string' ||
    !id ||
    isPlaceholder(id) ||
    id.startsWith('agent:') ||
    field(row, 'disposition') !== 'checked-pass' ||
    typeof pointer !== 'string' ||
    !validPath(pointer)
  )
    return;
  const receipt = field(row, 'comparison');
  const basis = field(receipt, 'basis'),
    shows = field(receipt, 'shows'),
    whole = field(receipt, 'whole');
  if (
    typeof basis !== 'string' ||
    !['call', 'artifact', 'record', 'field', 'verifier'].includes(basis) ||
    (shows !== 'support' && shows !== 'no-disagreement') ||
    (whole !== undefined && whole !== true)
  )
    return;
  if (pointer !== path && !(whole && path.startsWith(pointer + '/'))) return;
  if (container && !whole) return;
  return shows;
}

export function periodOnly(id: string, requested: RequestedFacts | undefined) {
  return id.endsWith(':freshness@1') || requested?.items.some((item) => item.time?.checkId === id);
}

export function coversPath(rows: readonly AdmittedCheck[], candidate: unknown, path: string) {
  const value = candidateAt(candidate, path);
  return (
    value !== undefined &&
    rows.some(
      (row) =>
        (row.path === path && row.disposition === 'checked-fail') ||
        creditOf(row, path, value !== null && typeof value === 'object'),
    )
  );
}
