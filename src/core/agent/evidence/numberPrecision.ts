import {
  decimalOf,
  MAX_ROUNDING_SPELLING_CHARS,
  plainOf,
  withoutTrailingZeros,
} from '../../../lib/decimal.js';

export { MAX_ROUNDING_SPELLING_CHARS, sameDecimalValue } from '../../../lib/decimal.js';

/** The shared precision rule for existing figures and opt-in plain decimals,
 * and the one exact reading of a number written in scientific notation. */
/** Decimal places the answer wrote the value with. */
export function decimalsOf(value: string): number {
  const dot = value.indexOf('.');
  return dot === -1 ? 0 : value.length - dot - 1;
}

/**
 * One whole token in scientific notation: `1.12e-02`, `3.358E+03`, `-5e7`.
 * Anchored, so a lookalike glued to letters or structure — a hash
 * (`9f3e10ab`), a version (`1.2e3-rc`), an id (`host-1e5`) — never matches:
 * the tokenizer's boundaries decide what stands alone.
 */
const SCIENTIFIC = /^[-+]?\d+(?:\.\d+)?e[-+]?\d+$/i;

/** The decimal a scientific spelling states, read exactly. */
export interface ScientificDecimal {
  /** The value with no exponent and no trailing fractional zero:
   *  `1.12e-02` → `0.0112`, `3.358e+03` → `3358`. */
  readonly exact: string;
  /** The value at the precision the spelling was written with, only when
   *  that is a fraction: `1.120e-2` → `0.01120`. A spelling with no
   *  fractional places after expansion (`3.358e+03`) has none — it is
   *  matched exactly, never rounded. */
  readonly written?: string;
}

/**
 * Read one standalone scientific spelling as the decimal it states — exactly,
 * through `decimalOf` (BigInt, no Number conversion) and within its bounds:
 * the spelling at most `MAX_ROUNDING_SPELLING_CHARS` characters, its exponent
 * within ±400, and the decimal it states within the same character bound.
 * `undefined` for any other token; outside the bounds a token stays a
 * spelling only.
 *
 * @example
 * ```ts
 * scientificDecimalOf('1.12e-02'); // { exact: '0.0112', written: '0.0112' }
 * scientificDecimalOf('1.2E+21');  // { exact: '1200000000000000000000' }
 * scientificDecimalOf('9f3e10ab'); // undefined — a hash, not a number
 * ```
 */
export function scientificDecimalOf(spelling: string): ScientificDecimal | undefined {
  if (!SCIENTIFIC.test(spelling)) return undefined;
  const decimal = decimalOf(spelling);
  if (decimal === undefined) return undefined;
  const exact = plainOf(withoutTrailingZeros(decimal));
  const written = decimal.scale > 0 ? plainOf(decimal) : undefined;
  // `written` keeps every fractional digit `exact` drops, so it is the longer.
  if ((written ?? exact).length > MAX_ROUNDING_SPELLING_CHARS) return undefined;
  return written === undefined ? { exact } : { exact, written };
}

/** True inside the answer's inclusive half-unit rounding interval.
 * Existing figures keep their exact historical numeric allowance. New plain
 * decimals supply original spellings and use the same interval without slack
 * or lossy Number subtraction. There is one rounding rule and one owner. */
export function roundsTo(
  x: number,
  f: number,
  decimals: number,
  spellings?: { readonly source: string; readonly answer: string },
): boolean {
  if (spellings === undefined) {
    const half = 0.5 * 10 ** -decimals;
    return Math.abs(x - f) <= half * (1 + 1e-9) + 1e-12;
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_ROUNDING_SPELLING_CHARS) {
    return false;
  }
  const source = decimalOf(spellings.source);
  const answer = decimalOf(spellings.answer);
  if (source === undefined || answer === undefined) return false;
  const scale = Math.max(source.scale, answer.scale, decimals + 1);
  // With256-character spellings and exponents capped at400, powers are
  // bounded at1056 decimal places before any BigInt exponentiation.
  const difference =
    source.coefficient * 10n ** BigInt(scale - source.scale) -
    answer.coefficient * 10n ** BigInt(scale - answer.scale);
  const magnitude = difference < 0n ? -difference : difference;
  return magnitude <= 5n * 10n ** BigInt(scale - decimals - 1);
}
