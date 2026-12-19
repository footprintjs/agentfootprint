import { readResultIdentity } from '../../../integrity/claim-binding/capture.js';
import { MAX_NEGATIVE_CLAIMS } from '../../../integrity/negative-claim/limits.js';
import { ownData } from '../../../lib/boundedJson.js';
import { timestamp } from '../../verification/observation/compare.js';
import { count, named, validWindow } from './contract.js';
import type { FindingAssessment, FindingReceipt, FindingRequest } from './types.js';

export function boundTo(request: FindingRequest, receipt: FindingReceipt) {
  ownData(receipt, [
    'requestId',
    'scope',
    'subject',
    'metric',
    'unit',
    'predicate',
    'revision',
    'window',
    'occurrence',
    'tool',
    'authorized',
    'identity',
    'outcome',
    'transient',
    'observedAt',
    'examined',
    'matches',
    'usable',
    'complete',
    'gaps',
    'conflict',
    'negative',
  ]);
  const { negative } = receipt;
  if (negative !== undefined) {
    ownData(negative, [
      'id',
      'path',
      'index',
      'kind',
      'notes',
      'code',
      'disposition',
      'tools',
      'results',
      'staleSince',
    ]);
    if (
      negative.notes !== undefined &&
      (!Array.isArray(negative.notes) ||
        negative.notes.some((note) => note !== 'absence-kind-normalized'))
    )
      return false;
  }
  return (
    [receipt.transient, receipt.complete, receipt.gaps, receipt.conflict].every(
      (value) => value === undefined || typeof value === 'boolean',
    ) &&
    receipt.requestId === request.id &&
    request.scopes.includes(receipt.scope) &&
    receipt.subject === request.subject &&
    receipt.metric === request.metric &&
    receipt.unit === request.unit &&
    receipt.predicate === request.predicate &&
    receipt.revision === request.revision &&
    validWindow(receipt.window) &&
    receipt.window.start === request.window.start &&
    receipt.window.end === request.window.end &&
    named(receipt.occurrence) &&
    named(receipt.tool)
  );
}

// The host supplies the typed checker row from this same authorized run. A
// completeness citation, a pooled result, or an absence envelope alone cannot settle this scope.
function established(read: FindingReceipt) {
  const row = read.negative;
  if (
    !row ||
    row.code !== 'established' ||
    row.disposition !== 'not-applicable' ||
    row.staleSince !== undefined ||
    (row.kind !== 'none' && row.kind !== 'not-found') ||
    !count(row.index) ||
    row.index >= MAX_NEGATIVE_CLAIMS ||
    !named(row.path) ||
    !Array.isArray(row.results) ||
    row.results.length !== 1 ||
    row.results[0] !== read.occurrence ||
    !Array.isArray(row.tools) ||
    row.tools.length !== 1 ||
    row.tools[0] !== read.tool
  )
    return false;
  const field = row.path.split('[')[0];
  if (
    !named(field) ||
    row.path !== `${field}[${row.index}]` ||
    row.id !== `agent:negative-claims:${field}#${row.index}`
  )
    return false;
  readResultIdentity(read.occurrence);
  return true;
}

export function assessRead(
  request: FindingRequest,
  read: FindingReceipt,
  now: number,
): FindingAssessment {
  const gap = (
    reason: FindingAssessment['reason'],
    recovery: FindingAssessment['recovery'] = 'stop',
  ): FindingAssessment => ({ status: 'unknown', reason, recovery, scope: read.scope });
  if (read.authorized !== true) return gap('unavailable');
  if (read.identity === 'ambiguous') return gap('ambiguous-identity', 'ask');
  if (read.identity === 'unresolved') return gap('unresolved-identity', 'resolve-identity');
  if (read.identity !== 'bound') return gap('wrong-record');
  if (read.outcome === 'failed') {
    return read.transient === true
      ? gap('transient-failure', 'retry-same-scope')
      : gap('read-failed');
  }
  if (read.outcome !== 'returned' || read.transient === true) return gap('wrong-record');
  if (read.conflict !== false)
    return gap(read.conflict === true ? 'conflicting-evidence' : 'conflict-unchecked');
  if (read.observedAt !== undefined || request.maxAgeMs !== undefined) {
    if (!timestamp(read.observedAt) || read.observedAt > now) return gap('freshness-unverified');
    if (request.maxAgeMs !== undefined && now - read.observedAt > request.maxAgeMs)
      return gap('stale-reading', 'refresh');
  }
  const { examined, matches, usable } = read;
  if (
    !count(examined) ||
    !count(matches) ||
    matches > examined ||
    (usable !== undefined && (!count(usable) || usable > matches)) ||
    (matches === 0 && usable === undefined)
  )
    return gap('unmeasured');
  const complete = read.complete === true && read.gaps === false;
  if (matches > 0) {
    if (read.negative?.code === 'established' && read.negative.kind !== 'complete')
      return gap('conflicting-evidence');
    if (request.intent === 'existence')
      return { status: 'found', reason: 'direct-match', recovery: 'stop' };
    if (usable === undefined || usable < matches)
      return { ...gap('missing-calculation-inputs', 'find-inputs'), status: 'partial' };
    if (!complete)
      return { ...gap('incomplete-coverage', 'read-missing-portion'), status: 'partial' };
    return { status: 'found', reason: 'check-measurement', recovery: 'stop' };
  }
  if (!complete) return gap('incomplete-coverage', 'read-missing-portion');
  if (request.intent === 'existence' && established(read))
    return { status: 'absent-in-scope', reason: 'established', recovery: 'stop' };
  return gap('no-verified-match');
}
