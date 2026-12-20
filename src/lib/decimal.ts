/** Exact decimal spelling shared by evidence comparison and typed JSON admission. */
/** A source spelling is kept only within this bound, never silently clipped. */
export const MAX_ROUNDING_SPELLING_CHARS = 256;

interface Decimal {
  readonly coefficient: bigint;
  readonly scale: number;
}

/** Exact decimal parts, including the exponent a finite JS number can print. */
export function decimalOf(spelling: string): Decimal | undefined {
  if (spelling.length > MAX_ROUNDING_SPELLING_CHARS) return undefined;
  const match = /^([-+]?)(\d+)(?:\.(\d+))?(?:e([-+]?\d+))?$/i.exec(spelling);
  if (match?.[2] === undefined) return undefined;
  const exponent = Number(match[4] ?? 0);
  // Native finite numbers print exponents from -324 to308. This also bounds
  // every power below when this internal helper receives malformed input.
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 400) return undefined;
  const fractional = match[3] ?? '';
  const magnitude = BigInt(match[2] + fractional);
  return {
    coefficient: match[1] === '-' ? -magnitude : magnitude,
    scale: fractional.length - exponent,
  };
}

/** The same value with every trailing fractional zero dropped. */
export function withoutTrailingZeros({ coefficient, scale }: Decimal): Decimal {
  let reduced = coefficient;
  let places = scale;
  while (places > 0 && reduced % 10n === 0n) {
    reduced /= 10n;
    places -= 1;
  }
  return { coefficient: reduced, scale: places };
}

/** `coefficient × 10^-scale` written out, with exactly `max(scale, 0)` fractional digits. */
export function plainOf({ coefficient, scale }: Decimal): string {
  const sign = coefficient < 0n ? '-' : '';
  const digits = (coefficient < 0n ? -coefficient : coefficient).toString();
  if (scale <= 0) return digits === '0' ? '0' : `${sign}${digits}${'0'.repeat(-scale)}`;
  const padded = digits.padStart(scale + 1, '0');
  return `${sign}${padded.slice(0, -scale)}.${padded.slice(-scale)}`;
}

/** An identity check for typed answers. No rounding allowance applies. */
export function sameDecimalValue(source: string, delivered: string): boolean {
  const before = decimalOf(source);
  const after = decimalOf(delivered);
  return (
    !!before &&
    !!after &&
    plainOf(withoutTrailingZeros(before)) === plainOf(withoutTrailingZeros(after))
  );
}
