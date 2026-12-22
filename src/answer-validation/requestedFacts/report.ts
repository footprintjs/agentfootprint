import { creditOf } from '../scope/comparison.js';
import { claimShapeOf } from '../../integrity/unsupported-claim/evaluate.js';
import { candidateAt } from '../paths.js';
import type { AnswerCheck, AnswerToolCallsView, ResolvedAnswerValidation } from '../types.js';
import { bindingDigest, blockedPath, noMatchDigest, scopedNoMatch } from './record.js';
import { targetOf } from './target.js';
import type { RequestedFacts, RequestedFactsReport, RequestedFactResult } from './types.js';

/** A call is a prerequisite, never proof of its subject, contents or time. */
function lookupOf(tool: string, calls: AnswerToolCallsView): RequestedFactResult['lookup'] {
  if (!calls.complete) return 'unavailable';
  const matches = calls.calls.filter((call) => call.name === tool);
  if (!matches.length) return 'no-lookup';
  if (matches.length !== 1) return 'unavailable';
  const call = matches[0];
  if (!call.callId.trim() || calls.calls.filter((c) => c.callId === call.callId).length !== 1)
    return 'unavailable';
  if (call.outcome === 'not-run') return 'not-run';
  if (call.outcome === 'error') return 'failed';
  return call.outcome === 'ok' ? 'returned' : 'unavailable';
}

export function admittedLookup(
  check: Record<string, unknown>,
  plan: RequestedFacts | undefined,
  calls: AnswerToolCallsView,
) {
  const tool = plan?.items.find(
    (item) => item.checkId === check.id && '/' + item.field === check.path,
  )?.tool;
  if (check.lookup !== 'no-match' || check.disposition !== 'not-applicable' || !tool)
    throw new Error('Invalid requested fact lookup.');
  return lookupOf(tool, calls) === 'returned' ? { lookup: 'no-match' as const } : undefined;
}

function decision(
  value: unknown,
  blocked: boolean,
  claim?: AnswerCheck,
  check?: AnswerCheck,
  lookup?: RequestedFactResult['lookup'],
  time?: RequestedFactResult['time'],
): Pick<RequestedFactResult, 'status' | 'explained'> {
  if (value === undefined) return { status: 'omitted' };
  const shape = claimShapeOf(value);
  if (shape.kind === 'doubt') {
    const explicit = value as { kind?: string; reason?: string } | null;
    return {
      status: 'unknown',
      explained: shape.declared && explicit?.kind === 'unknown' && !!explicit.reason?.trim(),
    };
  }
  if (claim?.disposition === 'checked-fail' || check?.disposition === 'checked-fail')
    return { status: 'contradiction' };
  // Unscoped .claims() agreement is never a passing comparison. The host
  // must independently attest the exact field in the declared scope.
  if (
    !blocked &&
    shape.kind === 'value' &&
    claim?.disposition === 'not-applicable' &&
    check?.path !== undefined &&
    creditOf(check, check.path, value !== null && typeof value === 'object') === 'support' &&
    (lookup === undefined || lookup === 'returned') &&
    (time === undefined || time === 'supported')
  )
    return { status: 'supported' };
  return { status: 'unverified' };
}

/** Only final comparisons, after the validation's last permission check.
 * No inference from a reason string or a successful neighbouring field. */
export function requestedFactsReport(
  config: ResolvedAnswerValidation,
  candidate: unknown,
  checks: readonly AnswerCheck[],
  claims: readonly AnswerCheck[],
  calls: AnswerToolCallsView,
  candidateDigest: string | undefined,
): RequestedFactsReport | undefined {
  const plan = config.requestedFacts;
  if (!plan) return;
  const target = targetOf(config, plan, checks);
  const items = plan.items.map(({ field, origin, checkId, tool, time: period }) => {
    const path = '/' + field;
    const match = (id: string) => checks.findIndex((row) => row.id === id && row.path === path);
    const checkIndex = match(checkId);
    const check = checks[checkIndex];
    // An independent host check need not depend on this served source.
    const blocked = target?.blocks(checkId, path) || blockedPath(checks, path);
    const claimIndex = claims.findIndex((row) => row.id === 'agent:claims:' + field);
    const claim = claims[claimIndex];
    const timeCheckIndex = period ? match(period.checkId) : -1;
    const when =
      period && target?.blocks(period.checkId, path)
        ? undefined
        : checks[timeCheckIndex]?.disposition;
    const time =
      period &&
      (when === 'checked-pass' && creditOf(checks[timeCheckIndex], path) === 'support'
        ? 'supported'
        : when === 'checked-fail'
        ? 'contradiction'
        : 'unknown');
    const outcome = tool === undefined ? undefined : lookupOf(tool, calls);
    const lookup =
      outcome === 'returned' &&
      !blocked &&
      scopedNoMatch(checks, path, check, time, timeCheckIndex < 0 ? undefined : timeCheckIndex)
        ? 'no-match'
        : outcome;
    const result: RequestedFactResult = {
      field,
      origin,
      ...(checkIndex >= 0 && { checkIndex }),
      ...(timeCheckIndex >= 0 && { timeCheckIndex }),
      ...(lookup && { lookup }),
      ...(time && { time }),
      ...(candidate === undefined
        ? { status: 'unverified' as const }
        : decision(candidateAt(candidate, path), blocked, claim, check, lookup, time)),
    };
    if (lookup === 'no-match')
      return Object.freeze({
        ...result,
        noMatchDigest: noMatchDigest(result, checks, candidateDigest),
      });
    return Object.freeze(
      result.status === 'supported'
        ? { ...result, claimIndex: checks.length + claimIndex }
        : result,
    );
  });
  const status =
    plan.source === 'model-proposed'
      ? 'provisional'
      : items.every((item) => item.status === 'supported')
      ? 'covered'
      : 'partial';
  const coverage: RequestedFactsReport = {
    source: plan.source,
    count: items.length,
    status,
    items: Object.freeze(items),
    ...(target?.indices && { targetCheckIndices: target.indices }),
  };
  if (status !== 'covered') return Object.freeze(coverage);
  const digest = bindingDigest(coverage, [...checks, ...claims], candidateDigest);
  if (!digest) return Object.freeze({ ...coverage, status: 'partial' as const });
  return Object.freeze({ ...coverage, bindingDigest: digest });
}
