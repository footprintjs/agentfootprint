import { claimShapeOf } from '../../integrity/unsupported-claim/evaluate.js';
import { isPlaceholder } from '../../redaction/marker.js';
import { candidateAt } from '../paths.js';
import {
  bindingDigest,
  coversRequest,
  noMatchDigest,
  scopedNoMatch,
} from '../requestedFacts/record.js';
import type { RequestedFactResult, RequestedFactsReport } from '../requestedFacts/types.js';
import { displayField } from '../scope/fields.js';
import { knownScope, type KnownScope } from '../scope/read.js';
import type { AnswerValidationReport } from '../types.js';
import { matchesSearchBinding } from '../verification/fields/search.js';
import { readDelivery } from './delivered.js';
import { renderAuthorizedScalar, type RequestedFactDisplay } from './scalar.js';

export type { RequestedFactDisplay } from './scalar.js';

export interface ExplainRequestedFactsOptions {
  /** The final validation report from that same completed run. */
  readonly report: AnswerValidationReport | undefined;
  /** The exact canonical JSON returned on success. Never supply a draft. */
  readonly content: string | undefined;
  /** Recheck permission and scope on each render, including on replay.
   * Return undefined to disclose nothing about this field. */
  readonly authorize: (field: string) => RequestedFactDisplay | undefined;
}

/** One display decision. A field's support never grants the whole answer Known. */
export interface RequestedFactExplanation {
  readonly status: RequestedFactResult['status'];
  /** True only when the text includes the supported number or boolean. */
  readonly valueShown: boolean;
  readonly lookup?: RequestedFactResult['lookup'];
  readonly time?: RequestedFactResult['time'];
  /** Zero-based comparison in this report, when available. */
  readonly checkIndex?: number;
  /** Plain text composed without the model's explanation or any diagnostic message. */
  readonly text: string;
}

function uncertainty(label: string): RequestedFactExplanation {
  return {
    status: 'unverified',
    valueShown: false,
    lookup: 'unavailable',
    text: `I can’t verify whether the ${label} check ran.`,
  };
}

function gap(item: RequestedFactResult, label: string): string {
  switch (item.lookup) {
    case 'no-lookup':
      return `I didn’t check ${label}.`;
    case 'not-run':
      return `The ${label} check didn’t run.`;
    case 'failed':
      return `The ${label} lookup failed.`;
    case 'no-match':
      return `The search found no match for ${label}. I can’t verify it.`;
  }
  if (item.time === 'unknown' || item.time === 'contradiction')
    return `I couldn’t verify ${label} for the requested time.`;
  if (item.status === 'contradiction')
    return `The proposed answer for ${label} disagrees with the evidence.`;
  // A shared tool can return a sibling value without reporting this field.
  if (item.lookup === 'returned')
    return item.status === 'omitted'
      ? `The lookup returned a result. I have no verified value for ${label} in this answer.`
      : `I received a result but couldn’t verify ${label}.`;
  return `I can’t verify ${label} from the available record.`;
}

function explain(
  item: RequestedFactResult,
  display: RequestedFactDisplay,
  coverage: RequestedFactsReport,
  report: AnswerValidationReport,
  candidate: object,
  support: KnownScope | undefined,
): RequestedFactExplanation {
  const { label } = display;
  const { status, lookup, checkIndex, field, time } = item;
  const check = checkIndex === undefined ? undefined : report.checks[checkIndex];
  const path = '/' + field;
  // A comparison cannot run after a failed or skipped lookup, or when
  // the field was omitted. The complete call record can still explain it.
  // A successful call without an authorized witness cannot supply a value.
  const noReading = lookup === 'no-lookup' || lookup === 'failed' || lookup === 'not-run';
  const missing =
    check?.disposition === 'unreachable' &&
    ((check.reason === 'missing-evidence' && noReading) ||
      (check.reason === 'missing-claim' &&
        status === 'omitted' &&
        (noReading || lookup === 'returned')));
  const paired =
    lookup === 'returned' &&
    check?.id === field + ':observation@1' &&
    (time === undefined || time === 'supported');
  const incomparable =
    paired &&
    status === 'unverified' &&
    check.disposition === 'unreachable' &&
    check.reason === 'sources-incomparable';
  const conflict =
    paired &&
    status === 'contradiction' &&
    check.disposition === 'checked-fail' &&
    check.reason === 'sources-disagree';
  const search =
    lookup === 'returned' &&
    status === 'unverified' &&
    check?.disposition === 'unreachable' &&
    check.reason?.startsWith('search-') &&
    report.searchCoverage?.fields.find((f) => f.checkIndex === checkIndex);
  const claims = report.checks.filter((row) => row.id === 'agent:claims:' + field);
  if (
    display.scoped !== true ||
    lookup === 'unavailable' ||
    claims.length !== 1 ||
    claims[0].path !== field ||
    !['not-applicable', 'checked-fail', 'unreachable'].includes(claims[0].disposition) ||
    !['app', 'user', 'model'].includes(item.origin) ||
    (coverage.targetCheckIndices !== undefined && report.toolFieldSource !== 'served') ||
    (lookup !== undefined &&
      !['returned', 'no-lookup', 'not-run', 'failed', 'no-match'].includes(lookup)) ||
    !['supported', 'unknown', 'omitted', 'unverified', 'contradiction'].includes(status) ||
    (time !== undefined && !['supported', 'contradiction', 'unknown'].includes(time)) ||
    (checkIndex !== undefined &&
      (!Number.isSafeInteger(checkIndex) ||
        check?.path !== path ||
        !check.id ||
        isPlaceholder(check.id) ||
        isPlaceholder(check.reason) ||
        check.id.startsWith('agent:') ||
        (!missing &&
          !incomparable &&
          !search &&
          !['checked-pass', 'not-applicable', 'checked-fail'].includes(check.disposition)))) ||
    (lookup === 'no-match' &&
      (!scopedNoMatch(report.checks, path, check, time, item.timeCheckIndex) ||
        item.noMatchDigest !== noMatchDigest(item, report.checks, report.candidateDigest)))
  )
    return uncertainty(label);

  const value = candidateAt(candidate, path);
  if ((status === 'omitted') !== (value === undefined)) return uncertainty(label);
  let text: string;
  let valueShown = false;
  if (status === 'supported') {
    // A partial list has no whole-list digest. Reuse the existing role checks
    // for this one value, its claim, period and any served target comparisons.
    if (
      coverage.status === 'partial' &&
      !bindingDigest(
        { ...coverage, items: [item], count: 1, status: 'covered' },
        report.checks,
        report.candidateDigest,
      )
    )
      return uncertainty(label);
    // Primitive comparisons on an enforcing report carry a native source
    // label. A shape or time check sharing the same path cannot replace it.
    if (
      report.mode === 'enforce' &&
      (typeof value === 'number' || typeof value === 'boolean') &&
      !support?.fields.some(
        (row) => row.field === field && row.checkIndexes.some((i) => i === checkIndex),
      )
    )
      return uncertainty(label);
    const claim = claimShapeOf(value);
    if (claim.kind !== 'value' || isPlaceholder(claim.face)) return uncertainty(label);
    const result = renderAuthorizedScalar(field, claim.face, display, check, item);
    if (!result) return uncertainty(label);
    ({ text, valueShown } = result);
  } else if (search) {
    text = `I couldn’t verify ${label}.`;
    if (search.missing?.length) text += ` Missing coverage for ${search.missing.join(', ')}.`;
  } else if (incomparable || conflict) {
    if (claims[0].disposition !== 'not-applicable') return uncertainty(label);
    text =
      display.discloseComparison !== true
        ? `I couldn’t verify ${label}.`
        : conflict
        ? `The two readings for ${label} disagree.`
        : `I couldn’t compare the two readings for ${label}.`;
  } else text = gap(item, label);
  return {
    status,
    valueShown,
    ...(lookup && { lookup }),
    ...(time && { time }),
    ...(checkIndex !== undefined && { checkIndex }),
    text,
  };
}

/**
 * Compose authorized, requested facts in declaration order after settlement.
 * Only a supported number or boolean can contribute a value. Missing scope gives
 * uncertainty. A refusal, mismatched candidate or missing permission yields no
 * answer. This reader performs no lookup, correction or change to the report.
 */
export function explainRequestedFacts({
  report: input,
  content,
  authorize,
}: ExplainRequestedFactsOptions): readonly RequestedFactExplanation[] | undefined {
  try {
    const delivery = readDelivery(input, content);
    if (!delivery) return;
    const { report, candidate } = delivery;
    const coverage = report.requestedFacts;
    if (
      !coverage ||
      (report.searchCoverage != null && !matchesSearchBinding(report)) ||
      (report.delivery !== undefined &&
        report.delivery !== 'as-checked' &&
        report.delivery !== 'recorded') ||
      (report.mode === 'enforce' && report.status !== 'passed') ||
      (coverage.source !== 'app' && coverage.source !== 'user-confirmed') ||
      (coverage.status === 'partial'
        ? coverage.bindingDigest !== undefined
        : !coversRequest(report)) ||
      !Array.isArray(coverage.items) ||
      coverage.count !== coverage.items.length ||
      coverage.count < 1 ||
      coverage.count > 32
    )
      return;
    const { scope } = knownScope(report, report.candidateDigest ?? '');
    const seen = new Set<string>();
    const result: RequestedFactExplanation[] = [];
    for (const item of coverage.items) {
      if (typeof item.field !== 'string' || !displayField('/' + item.field) || seen.has(item.field))
        return;
      seen.add(item.field);
      const display = authorize(item.field);
      if (!display?.label?.trim() || isPlaceholder(display.label)) continue;
      result.push(explain(item, display, coverage, report, candidate, scope));
    }
    return result.length ? result : undefined;
  } catch {
    return;
  }
}
