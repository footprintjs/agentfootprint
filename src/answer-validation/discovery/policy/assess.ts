import { recoverable } from './recovery.js';
import { copyJson } from '../../../lib/boundedJson.js';
import { timestamp } from '../../verification/observation/compare.js';
import { readRequest } from './contract.js';
import { assessRead, boundTo } from './read.js';
import type { FindingAssessment, FindingReceipt, FindingRequest } from './types.js';

function unresolved(
  reason: 'invalid-request' | 'confirm-request' | 'wrong-record',
): FindingAssessment {
  return { status: 'unknown', reason, recovery: reason === 'wrong-record' ? 'stop' : 'ask' };
}

/**
 * Assess the current receipt for each required scope at a pinned Unix millisecond clock.
 * The host retains earlier attempts separately and binds each read to the chosen tool.
 * A match is readiness for answer verification. A negative holds only in the named scope.
 */
export function assessFinding(
  input: FindingRequest,
  current: readonly FindingReceipt[],
  now: number,
): FindingAssessment {
  const request = readRequest(input);
  if (!request) return unresolved('invalid-request');
  if (request.origin === 'model-proposed') return unresolved('confirm-request');
  if (!timestamp(now)) return unresolved('wrong-record');
  try {
    const receipts = copyJson(current, 262144, true, 6) as readonly FindingReceipt[];
    if (!Array.isArray(receipts) || receipts.length > request.scopes.length)
      return unresolved('wrong-record');
    const seen = new Set<string>();
    const checked = new Map<string, FindingAssessment>();
    for (const read of receipts) {
      if (!boundTo(request, read) || seen.has(read.occurrence) || checked.has(read.scope))
        return unresolved('wrong-record');
      seen.add(read.occurrence);
      checked.set(read.scope, assessRead(request, read, now));
    }
    // Evaluate in request order. A sparse plan or empty list is refused before this point.
    const decisions = request.scopes.flatMap((scope) => checked.get(scope) ?? []);
    const missing = request.scopes.find((scope) => !checked.has(scope));
    const match = decisions.find((item) => item.status === 'found');
    if (
      match &&
      (request.intent === 'existence' ||
        (!missing && decisions.every((item) => item.status === 'found')))
    )
      return match;
    if (!missing && decisions.every((item) => item.status === 'absent-in-scope'))
      return { status: 'absent-in-scope', reason: 'established', recovery: 'stop' };

    const status =
      match || decisions.some((item) => item.status === 'partial') ? 'partial' : 'unknown';
    const blocking = decisions.find(
      (item) =>
        item.status === 'partial' ||
        (item.status === 'unknown' && item.reason !== 'no-verified-match'),
    );
    if (blocking) return { ...blocking, status };
    // A complete zero without a typed negative cannot prove absence. It still leaves another
    // explicitly requested source available for an authorized existence check.
    if (missing)
      return {
        status,
        reason: 'unchecked-scope',
        recovery: recoverable('unchecked-scope') ?? 'stop',
        scope: missing,
      };
    const unverified = decisions.find((item) => item.reason === 'no-verified-match');
    return unverified ? { ...unverified, status } : unresolved('wrong-record');
  } catch {
    return unresolved('wrong-record');
  }
}
