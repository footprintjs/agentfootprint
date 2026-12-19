import { readDisplayName } from '../../lib/displayName.js';
import { isPlaceholder } from '../../redaction/marker.js';
import { readToolFailureCategory } from '../../semantics/toolFailure.js';
import { toolCallsView } from '../toolLedger.js';
import type { ActionClaimInput } from './types.js';

type Claim = NonNullable<ActionClaimInput['claim']>;
type Prior = ActionClaimInput['prior'];
type RecordView = NonNullable<ActionClaimInput['record']>;
const valid = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 256 && !!value.trim() && !isPlaceholder(value);

export function validPrior(prior: Prior): boolean {
  return (
    valid(prior?.messageId) &&
    valid(prior.runId) &&
    ['model', 'parser', 'app', 'renderer', 'framework', 'unknown'].includes(prior.author) &&
    ['displayed', 'intercepted', 'unknown'].includes(prior.delivery)
  );
}

function count(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/** Topic text comes exclusively from the app. Reuse the display-name guard
 * and restrict this noun phrase to letters, numbers, spaces and hyphens. */
export function validClaim(claim: Claim, prior: Prior): boolean {
  return (
    claim?.messageId === prior.messageId &&
    claim.runId === prior.runId &&
    valid(claim.tool) &&
    count(claim.calls) &&
    (claim.timeouts === undefined || (count(claim.timeouts) && claim.timeouts <= claim.calls)) &&
    valid(claim.displayName) &&
    readDisplayName(claim.displayName) === claim.displayName &&
    /^[\p{L}\p{N}][\p{L}\p{N} -]*$/u.test(claim.displayName)
  );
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
    view.calls.some((call) => !valid(call.name) || !valid(call.callId))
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
  const wrongCalls = claim.calls !== ran;
  const wrongTimeouts =
    asserted !== undefined && (asserted < timeouts || asserted > timeouts + unknown);
  const verdict =
    wrongCalls || wrongTimeouts
      ? 'contradicted'
      : asserted !== undefined && unknown
      ? 'unverified'
      : 'confirmed';
  return { ran, failed, timeouts, unknown, wrongCalls, wrongTimeouts, verdict } as const;
}
