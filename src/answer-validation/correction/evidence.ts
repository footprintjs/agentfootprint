import { readDisplayName } from '../../lib/displayName.js';
import { isPlaceholder } from '../../redaction/marker.js';
import { readToolFailureCategory } from '../../semantics/toolFailure.js';
import { toolCallsView } from '../toolLedger.js';
import type { ActionClaimInput } from './types.js';

type Claim = NonNullable<ActionClaimInput['claim']>;
type Prior = ActionClaimInput['prior'];
type RecordView = NonNullable<ActionClaimInput['record']>;
export const identifier = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 256 && !!value.trim() && !isPlaceholder(value);

export function validPrior(prior: Prior): boolean {
  return (
    identifier(prior?.messageId) &&
    identifier(prior.runId) &&
    ['model', 'parser', 'app', 'renderer', 'framework', 'unknown'].includes(prior.author) &&
    ['displayed', 'intercepted', 'unknown'].includes(prior.delivery)
  );
}

export function count(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/** Topic text comes exclusively from the app. Reuse the display-name guard
 * and restrict this noun phrase to letters, numbers, spaces and hyphens. */
export function validClaim(claim: Claim, prior: Prior): boolean {
  return (
    claim?.messageId === prior.messageId &&
    claim.runId === prior.runId &&
    identifier(claim.tool) &&
    count(claim.calls) &&
    (claim.timeouts === undefined || (count(claim.timeouts) && claim.timeouts <= claim.calls)) &&
    identifier(claim.displayName) &&
    readDisplayName(claim.displayName) === claim.displayName &&
    /^[\p{L}\p{N}][\p{L}\p{N} -]*$/u.test(claim.displayName)
  );
}

interface Totals {
  readonly ran: number;
  readonly timeouts: number;
  readonly unknown: number;
}

/** Every count comparison uses the same bounds, including replacement counts. */
export function fieldVerdict(field: 'calls' | 'timeouts', value: number, counts?: Totals) {
  if (!counts) return 'unverified';
  if (field === 'calls') return value === counts.ran ? 'confirmed' : 'contradicted';
  if (value < counts.timeouts || value > counts.timeouts + counts.unknown) return 'contradicted';
  return counts.unknown ? 'unverified' : 'confirmed';
}

/** No absence from a partial view. A repeated ID cannot identify one failure.
 * An error alone only bounds the number of possible timeouts. */
export function compare(claim: Claim, record?: RecordView) {
  if (record?.completed !== true || record.runId !== claim.runId) return;
  const view = toolCallsView(record.toolCalls, 10_000);
  if (!view.complete || Object.hasOwn(record.toolCalls, 'inFlight')) return;
  const calls = new Map(view.calls.map((call) => [call.callId, call]));
  if (
    calls.size !== view.calls.length ||
    view.calls.some((call) => !identifier(call.name) || !identifier(call.callId))
  )
    return;

  const failures = record.failures === undefined ? [] : record.failures;
  if (!Array.isArray(failures)) return;
  const byId = new Map<string, string>();
  for (const failure of failures) {
    const call = calls.get(failure?.toolCallId);
    if (
      call?.outcome !== 'error' ||
      failure.runId !== record.runId ||
      call.name !== failure.toolName ||
      failure.outcome !== 'failed' ||
      readToolFailureCategory(failure.category) === undefined ||
      byId.has(call.callId)
    )
      return;
    byId.set(call.callId, failure.category);
  }

  let ran = 0,
    failed = 0,
    timeouts = 0,
    unknown = 0;
  for (const call of calls.values()) {
    if (call.name !== claim.tool || call.outcome === 'not-run') continue;
    ran++;
    if (call.outcome !== 'error') continue;
    failed++;
    const category = byId.get(call.callId);
    if (category === 'timeout') timeouts++;
    if (category === undefined || category === 'unknown') unknown++;
  }
  const asserted = claim.timeouts;
  const totals = { ran, timeouts, unknown };
  const wrongCalls = fieldVerdict('calls', claim.calls, totals) === 'contradicted';
  const wrongTimeouts =
    asserted !== undefined && fieldVerdict('timeouts', asserted, totals) === 'contradicted';
  const verdict =
    wrongCalls || wrongTimeouts
      ? 'contradicted'
      : asserted !== undefined && unknown
      ? 'unverified'
      : 'confirmed';
  return { ran, failed, timeouts, unknown, wrongCalls, wrongTimeouts, verdict } as const;
}
