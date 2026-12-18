import { ownData } from '../../../../lib/boundedJson.js';
import type { TimeClaimOptions, TimeClaimRange } from '../../../../time/claim.js';
import { AXIS_UNITS, durationMs } from '../../../../time/duration.js';
import { instantOf } from '../../../../time/instant.js';
import { isTimeRange } from '../../../../time/range.js';

export type TimeClaimReading =
  | { readonly claimed: TimeClaimRange; readonly duration?: { start: number; end: number } }
  | { readonly reason: 'invalid-claim' | 'claim-unrecognized' | 'claim-absent' };

/** Only the exact numeral at the declared position. Never search a draft or exempt its twins. */
function durationOf(answer: string, start: unknown, claimed: TimeClaimRange) {
  if (
    typeof start !== 'number' ||
    !Number.isSafeInteger(start) ||
    start < 0 ||
    start >= answer.length
  )
    return;
  if (start !== 0 && !/[\s([{"'‘“]$/u.test(answer.slice(start - 1, start))) return;
  const match =
    /^([1-9]\d{0,14})[ \t]+(seconds?|minutes?|hours?|days?|weeks?)(?=$|[\s.,;:!?)}\]"'’”])/iu.exec(
      answer.slice(start, start + 64),
    );
  if (!match || match[0].length >= 64) return;
  const [, digits, unit] = match;
  const ms = durationMs(digits + unit[0].toLowerCase(), AXIS_UNITS);
  const from = instantOf(claimed.from, 'strict');
  const to = instantOf(claimed.to, 'strict');
  if (!from || !to || to.nanos !== from.nanos || to.ms - from.ms !== ms) return;
  return { start, end: start + digits.length };
}

/** JS hosts can accidentally return promises. Never adopt them or let rejection escape. */
export function asynchronous(value: unknown): boolean {
  if (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  ) {
    void Promise.resolve(value).catch(() => undefined);
    return true;
  }
  return false;
}

export function projectionOf(options: TimeClaimOptions, answer: string): TimeClaimReading {
  try {
    const projected = options.read(answer, options);
    if (asynchronous(projected)) return { reason: 'invalid-claim' };
    if (projected === null) return { reason: 'claim-absent' };
    if (projected === undefined) return { reason: 'claim-unrecognized' };
    const { durationStart, ...claimed } = ownData(projected, ['from', 'to', 'durationStart']);
    if (!isTimeRange(claimed)) return { reason: 'invalid-claim' };
    if (durationStart === undefined) return { claimed };
    const duration = durationOf(answer, durationStart, claimed);
    return duration ? { claimed, duration } : { reason: 'invalid-claim' };
  } catch {
    return { reason: 'invalid-claim' };
  }
}

export function sampleRange(value: unknown): TimeClaimRange | undefined {
  if (value === undefined || asynchronous(value)) return;
  const range = ownData(value, ['from', 'to']);
  return isTimeRange(range) ? { from: range.from, to: range.to } : undefined;
}
