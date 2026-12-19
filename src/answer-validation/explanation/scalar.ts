import { isPlaceholder } from '../../redaction/marker.js';
import type { RequestedFactResult } from '../requestedFacts/types.js';
import type { AnswerCheck } from '../types.js';

/** App-approved plain text. Use a noun such as "rain" or "peak latency". */
export interface RequestedFactDisplay {
  readonly label: string;
  /** Suffix for a checked number, including any space, e.g. " ms". */
  readonly unit?: string;
  /** True only for a complete, authorized record covering the right run,
   * request, subject, interval, attempt and source. Otherwise show uncertainty. */
  readonly scoped: boolean;
  /** Permit a notice about disagreement or missing corroboration for this
   * field's enrolled observation. Off by default. No peer value is copied. */
  readonly discloseComparison?: boolean;
}

const observationPass = new Set([
  'matches-current',
  'matches-history',
  'sources-agree',
  'primary-disputed',
  'primary-uncorroborated',
]);

/** The caller checks the admitted comparison and its scope. A positive
 * observation without a classification might hide a disputed primary. */
export function renderAuthorizedScalar(
  field: string,
  value: unknown,
  display: RequestedFactDisplay | undefined,
  check: AnswerCheck | undefined,
  request?: RequestedFactResult,
) {
  if (display?.scoped !== true || !display.label?.trim() || isPlaceholder(display.label)) return;
  const { label, unit = '' } = display;
  let primary = false;
  if (check?.id === field + ':observation@1') {
    if (
      check.path !== '/' + field ||
      check.disposition !== 'checked-pass' ||
      !check.reason ||
      !observationPass.has(check.reason) ||
      (request &&
        (check.reason === 'matches-history'
          ? request.lookup !== undefined
          : request.lookup !== 'returned'))
    )
      return;
    primary = check.reason === 'primary-disputed' || check.reason === 'primary-uncorroborated';
  }
  const compact = !request && !primary;
  let text: string;
  if (typeof value === 'boolean') {
    text = compact
      ? label + ' ' + (value ? 'true' : 'false')
      : `The ${primary ? 'primary ' : ''}source reported ${value ? '' : 'no '}${label}.`;
  } else if (typeof value === 'number' && Number.isFinite(value)) {
    text = compact
      ? label + ' ' + value + unit
      : `The ${primary ? 'primary ' : ''}reading for ${label} was ${value}${unit}.`;
  } else return { text: `The check for ${label} passed.`, valueShown: false };
  if (primary && display.discloseComparison === true)
    text +=
      check?.reason === 'primary-disputed'
        ? ' A second reading disagrees.'
        : ' I couldn’t confirm this reading with a second source.';
  return { text, valueShown: true };
}
