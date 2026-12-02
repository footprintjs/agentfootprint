import { instantOf, type ParsedInstant } from './instant.js';

/** The smallest tick a tool accepts for a declared ISO or wall bound. */
export type BoundResolution = 's' | 'ms' | 'us' | 'ns';

const FRACTION_DIGITS: Readonly<Record<BoundResolution, number>> = { s: 0, ms: 3, us: 6, ns: 9 };

export function isBoundResolution(value: unknown): value is BoundResolution {
  return typeof value === 'string' && Object.hasOwn(FRACTION_DIGITS, value);
}

export function resolutionDigits(resolution: BoundResolution): number {
  return FRACTION_DIGITS[resolution];
}

export function resolutionNanos(resolution: BoundResolution): number {
  return 10 ** (9 - resolutionDigits(resolution));
}

/** Parse a declared spelling. Wall text uses a temporary UTC offset until the zone is resolved. */
export function resolvedBoundText(
  value: unknown,
  as: unknown,
  resolution: BoundResolution,
): ParsedInstant | undefined {
  if (
    !isBoundResolution(resolution) ||
    typeof value !== 'string' ||
    (as !== 'iso' && as !== 'wall')
  ) {
    return undefined;
  }
  const writtenDigits = /\.(\d+)/.exec(value)?.[1]?.length ?? 0;
  if (writtenDigits > resolutionDigits(resolution)) return undefined;
  return instantOf(as === 'wall' ? value + 'Z' : value, 'strict');
}
