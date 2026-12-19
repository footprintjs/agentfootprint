import { isPlaceholder } from '../../../redaction/marker.js';
import type { Decision } from '../types.js';
import type { ObservationField, ObservationReceipt } from './types.js';

type Reading = ObservationReceipt['values'][string];

export const valueReasons = Object.freeze([
  'wrong-scope',
  'wrong-snapshot',
  'missing-value',
  'different-value',
  'matches-current',
  'matches-history',
  'sources-agree',
  'sources-disagree',
  'sources-incomparable',
  'primary-disputed',
  'primary-uncorroborated',
]);
export const timeReasons = Object.freeze([
  'wrong-scope',
  'wrong-snapshot',
  'undated',
  'invalid-time',
  'future-reading',
  'stale-reading',
  'within-age',
]);

const gap = (reason: string): Decision => ({ disposition: 'unreachable', reason });
const fail = (reason: string): Decision => ({ disposition: 'checked-fail', reason });
const pass = (reason: string): Decision => ({ disposition: 'checked-pass', reason });

export const timestamp = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && Math.abs(value) <= 8640000000000000;

function fresh(
  { asOfMs, maxAgeMs }: NonNullable<ObservationField['freshness']>,
  measured: unknown,
): Decision {
  if (measured === undefined) return gap('undated');
  if (!timestamp(measured)) return gap('invalid-time');
  if (measured > asOfMs) return fail('future-reading');
  return asOfMs - measured > maxAgeMs ? fail('stale-reading') : pass('within-age');
}

function mismatch(field: ObservationField, row?: Reading) {
  if (row?.subject !== field.subject || row.scope !== field.scope || row.unit !== field.unit)
    return 'wrong-scope';
  if (field.snapshot !== undefined && row.snapshot !== field.snapshot) return 'wrong-snapshot';
  return;
}

function usable(value: unknown) {
  return (
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value)) ||
    (typeof value === 'string' &&
      value.trim().length > 0 &&
      !isPlaceholder(value) &&
      value.trim().toLowerCase() !== 'unknown')
  );
}

/** Undated readings require an exact period in scope. If either source gives a
 * measurement time, both must give exactly the same valid time. */
function comparable(field: ObservationField, first: Reading, second: Reading) {
  return (
    !mismatch(field, second) &&
    usable(second.value) &&
    typeof first.value === typeof second.value &&
    first.measuredAtMs === second.measuredAtMs &&
    (first.measuredAtMs === undefined || timestamp(first.measuredAtMs))
  );
}

export function compareObservation(
  field: ObservationField,
  time: boolean,
  value: unknown,
  data: unknown,
): Decision {
  const { primary, other } = data as { primary: Reading; other?: Reading };
  const problem = mismatch(field, primary);
  if (problem) return gap(problem);
  if (time && field.freshness) return fresh(field.freshness, primary.measuredAtMs);
  if (!usable(primary.value)) return gap('missing-value');
  const matches = value === primary.value;
  if (!field.compare)
    return matches
      ? pass(field.historicalOccurrence ? 'matches-history' : 'matches-current')
      : fail('different-value');
  const designated = field.compare.policy === 'primary';
  if (!other || !comparable(field, primary, other)) {
    if (!matches) return fail('different-value');
    return designated ? pass('primary-uncorroborated') : gap('sources-incomparable');
  }
  if (other.value !== primary.value)
    return designated && matches ? pass('primary-disputed') : fail('sources-disagree');
  return matches ? pass('sources-agree') : fail('different-value');
}
