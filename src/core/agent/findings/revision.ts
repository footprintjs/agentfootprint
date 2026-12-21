/** Request-only projection. A lexical miss cannot adjudicate a claim or authorize a result. */
import { copyJson } from '../../../lib/boundedJson.js';
import { canonicalForm, normalizeToken, tokenize } from '../../../lib/normalize.js';
import { MAX_REPORTED_VALUES } from '../evidence/limits.js';
import { NUMBER_WITH_TAIL } from '../evidence/quantity.js';
import { numericCommaItems } from '../evidence/numericCommaItems.js';
import { splitNumericRange } from '../evidence/numericRanges.js';
import { scientificDecimalOf } from '../evidence/numberPrecision.js';

export const GUARDED_FINDINGS_LAYOUT = 'late-v2-guarded' as const;

export const PRIOR_LAYOUT = 'late-v2-prior' as const;
export const BOTH_LAYOUT = 'late-v2-prior-guarded' as const;

/** Keep an absent/redacted carrier distinct from a call that never requested review. */
export interface FindingsRevision {
  readonly unsupported: unknown;
}

/** A clipped checkpoint can resemble an empty lexical check. Require the explicit reason. */
export function timeOnlyRevision(carrier: unknown): boolean {
  if (!carrier || typeof carrier !== 'object') return false;
  const marker = Object.getOwnPropertyDescriptor(carrier, 'timeOnly')?.value;
  const values = Object.getOwnPropertyDescriptor(carrier, 'values')?.value;
  return marker === true && Array.isArray(values) && values.length === 0;
}

/** Read only the bounded guard verdict. Never parse a draft, tool result or host instructions. */
export function disputedPart({ unsupported }: FindingsRevision) {
  // A checkpoint or saved record may be masked. Read no neighbouring
  // evidence (scripts, quoted draft, conclusions) and never invoke a getter.
  const slot =
    unsupported && typeof unsupported === 'object'
      ? Object.getOwnPropertyDescriptor(unsupported, 'values')
      : undefined;
  const values = copyJson(slot?.value, 65_536, false);
  // Route caps the hand-off without a completeness bit. At the cap a
  // thirteenth spelling could be hidden, so no assertion is safe to reissue.
  if (!Array.isArray(values) || values.length === 0 || values.length >= MAX_REPORTED_VALUES)
    throw new Error('Unavailable findings review.');
  const flags = new Set<string>();
  const keyOf = (value: string) => canonicalForm(normalizeToken(value));
  for (const item of values) {
    // A clipped token cannot identify one spelling safely. Withhold the
    // projection instead of publishing a note that might be the disputed one.
    if (
      typeof item?.value !== 'string' ||
      typeof item.shape !== 'string' ||
      item.value === 'REDACTED' ||
      item.value.endsWith('…') ||
      !keyOf(item.value)
    )
      throw new Error('Unavailable lexical finding.');
    flags.add(keyOf(item.value));
  }

  // Match whole values and ordinary answer spellings. A reading of 75
  // cannot remove 175, a version or a structured identifier by substring.
  const hit = (value: string) => flags.has(keyOf(value));
  function disputed(value: unknown): boolean {
    if (value === null || value === undefined) return false;
    if (Array.isArray(value)) return value.some(disputed);
    if (typeof value === 'object')
      return Object.entries(value).some(([key, child]) => disputed(key) || disputed(child));
    if (typeof value !== 'string') return hit(String(value));
    if (hit(value)) return true;
    for (const token of tokenize(value)) {
      if (flags.has(canonicalForm(token))) return true;
      const quantity = NUMBER_WITH_TAIL.exec(token);
      if (quantity?.[1] !== undefined && hit(quantity[1])) return true;
      const range = splitNumericRange(token);
      if (range && (hit(range.first) || hit(range.last))) return true;
      for (const field of numericCommaItems(token)) if (hit(field.spelling)) return true;
      const decimal = scientificDecimalOf(token);
      if (decimal && hit(decimal.exact)) return true;
    }
    return false;
  }

  return disputed;
}

export function revisionFilter(review?: FindingsRevision) {
  const disputed = review ? disputedPart(review) : () => false;
  // Only admitted, bounded frame entries reach here. Remove a whole assertion
  // for a compound hit. Never edit its value or turn a fragment into a new claim.
  return (bucket: string, entry: unknown): unknown => {
    if (bucket.endsWith('Ids') || bucket === 'noise') return entry;
    if (bucket !== 'facts' && bucket !== 'evidenceRefs' && bucket !== 'limitations')
      return disputed(entry) ? undefined : entry;
    const row = entry as Record<string, unknown>;
    if (row.referenceStatus !== 'current-context-result' || row.unknownId === true)
      return undefined;
    const prior = row.assertions as unknown[];
    const assertions = prior.filter((assertion) => !disputed(assertion));
    if (bucket === 'facts' && assertions.length === 0) return undefined;
    const kept: Record<string, unknown> = { ...row, assertions };
    for (const key of ['line', 'settles', 'proposition']) if (disputed(row[key])) delete kept[key];
    if (assertions.length !== prior.length)
      kept.withheldAssertions =
        (typeof row.withheldAssertions === 'number' ? row.withheldAssertions : 0) +
        prior.length -
        assertions.length;
    return kept;
  };
}
