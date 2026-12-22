import type { ScopeRelation } from '../../../../integrity/negative-claim/readings.js';
import { periodVerdict } from '../../../../semantics/coverage/period.js';
import type { ArgumentReading } from '../../../../semantics/coverage/search/inEffect.js';
import type { DeclaredCoverage } from '../../../../semantics/coverage/types.js';
import { declaredRange, periodTimeCheck } from '../../../../time/check.js';
import { readBack } from '../../../../time/convert/readBack.js';
import { compareInstants, instantOf, type Instant } from '../../../../time/instant.js';
import {
  FACT_UNITS,
  formArguments,
  hasBoundResolution,
  sugarForms,
  type PeriodFacts,
  type PeriodForm,
} from '../../../../time/periodForm.js';
import { sameRange, stepMsOf, type TimeRange } from '../../../../time/range.js';
import { windowEndpointOf } from '../../../../time/windowEndpoint.js';
import type { Declaration } from './relation.js';

/** Alternate spellings must identify one interval. When absolute bounds also
 * identify it, the clock allowance for a relative spelling cannot move them. */
function requestedRange(
  asked: Readonly<Record<string, unknown>>,
  forms: readonly PeriodForm[],
  now: string,
) {
  let range: TimeRange | undefined;
  let form = -1;
  let resolved = false;
  for (const [index, shape] of forms.entries()) {
    const candidate = readBack(asked, shape, { now, precise: true });
    if (!candidate) continue;
    if (range && !sameRange(range, candidate)) return;
    if (!range || shape.kind !== 'lookback') form = index;
    range = candidate;
    resolved ||= hasBoundResolution(shape);
  }
  return range && { range, form, resolved };
}

/** Compare the tool's stated read with the requested period at dispatch, even
 * without the optional time layer. A tool's period declaration still applies
 * if a search classifies its argument as a filter. */
export function readTime(
  asked: Readonly<Record<string, unknown>>,
  times: readonly ArgumentReading[],
  row: DeclaredCoverage,
  { period, dispatchedAt }: Declaration,
): ScopeRelation['relation'] | undefined {
  if (!row.period || (!times.length && !period)) return 'same';
  const { queried, held } = row.period;
  const forms = period ? sugarForms(period) : [];
  if (
    times.length &&
    times.every((t) => t.kind === 'any') &&
    !forms.some((shape) =>
      formArguments(shape).some((a) => a.role !== 'zone' && Object.hasOwn(asked, a.argument)),
    )
  ) {
    // For "any time" the read must cover everything held to establish a total or absence.
    return held !== 'unknown' && periodVerdict({ queried: held, held: queried }) === 'covered'
      ? 'same'
      : 'narrower';
  }
  if (!period || !dispatchedAt) return;
  const facts = period as PeriodFacts;
  try {
    const request = requestedRange(asked, forms, dispatchedAt);
    if (!request) return;
    const { range, form, resolved } = request;
    // Refuse an unrepresentable end. The shared check reports no
    // difference both for a match and when normalization fails.
    const read = declaredRange(queried, stepMsOf(facts.granularity, FACT_UNITS));
    const first = instantOf(read.from, 'strict');
    const last = instantOf(queried.to, 'lenient');
    const start = instantOf(range.from, 'strict');
    const end = instantOf(range.to, 'strict');
    if (!first || !last || !start || !end) return;

    // Both inclusive spans must intersect the half-open request before
    // clock tolerance or sample padding. periodVerdict checks the two
    // spans against each other, so all three must share an instant.
    const outside = (a: Instant, b: Instant) =>
      compareInstants(a, end) >= 0 || compareInstants(b, start) < 0;
    if (outside(first, last)) return 'other';
    if (held !== 'unknown') {
      const oldest = instantOf(held.from, 'lenient');
      const newest = instantOf(held.to, 'lenient');
      if (!oldest || !newest) return;
      if (outside(oldest, newest)) return 'other';
    }

    // The legacy millisecond allowance must not turn one sample into
    // full coverage or discard a declared tick or sub-millisecond bound.
    const exact =
      resolved ||
      end.ms - start.ms <= 2 ||
      compareInstants(first, last) === 0 ||
      [first, last, start, end].some((at) => at.nanos !== 0);
    const differs = periodTimeCheck({
      window: {
        how: 'bound',
        form,
        asked: range,
        ...(exact && {
          person: { ...range, source: 'control', endpoint: windowEndpointOf(range.to) },
        }),
      },
      declared: [queried],
      facts,
      forms,
      now: dispatchedAt,
    })?.differs;
    if (!differs) return 'same';
    return !differs.extra.length ? 'narrower' : !differs.missing.length ? 'wider' : 'other';
  } catch {
    // A duration can parse but extend outside the supported calendar.
    return;
  }
}
