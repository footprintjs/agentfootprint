import { resolvedBoundText, type BoundResolution } from './boundResolution.js';
import { daysInMonth, instantOf } from './instant.js';
import type { WallTime } from './zone.js';

/** How one bound is written: an instant with its offset, epoch milliseconds or seconds, a calendar date, a wall time. */
export type BoundAs = 'iso' | 'epoch-ms' | 'epoch-s' | 'date' | 'wall';

// ─── Wall times and dates as text ────────────────────────────────────────

const WALL_TEXT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
const DATE_TEXT = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A wall time written with no offset, and the step its spelling is precise to. */
export function wallOf(
  text: unknown,
): { readonly wall: WallTime; readonly stepMs: number } | undefined {
  if (typeof text !== 'string') return undefined;
  const m = WALL_TEXT.exec(text);
  if (m === null) return undefined;
  const wall: WallTime = {
    year: Number(m[1]),
    month: Number(m[2]),
    day: Number(m[3]),
    hour: Number(m[4]),
    minute: Number(m[5]),
    second: m[6] === undefined ? 0 : Number(m[6]),
    millisecond: m[7] === undefined ? 0 : Number(m[7].padEnd(3, '0')),
  };
  if (wall.year < 0 || wall.month < 1 || wall.month > 12) return undefined;
  if (wall.day < 1 || wall.day > daysInMonth(wall.year, wall.month)) return undefined;
  if (wall.hour > 23 || wall.minute > 59 || (wall.second ?? 0) > 59) return undefined;
  return { wall, stepMs: m[7] !== undefined ? 1 : m[6] !== undefined ? 1_000 : 60_000 };
}

/** A calendar date `YYYY-MM-DD`, day-checked. */
export function dateOf(
  text: unknown,
): { readonly year: number; readonly month: number; readonly day: number } | undefined {
  if (typeof text !== 'string') return undefined;
  const m = DATE_TEXT.exec(text);
  if (m === null) return undefined;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return undefined;
  return { year, month, day };
}

// ─── A declared value's spelling ─────────────────────────────────────────

/** Whether a single bound value is written the way `as` declares. */
export function isBoundValue(value: unknown, as: BoundAs, resolution?: BoundResolution): boolean {
  if (resolution !== undefined) return resolvedBoundText(value, as, resolution) !== undefined;
  switch (as) {
    case 'iso':
      return instantOf(value, 'strict') !== undefined;
    case 'epoch-ms':
    case 'epoch-s':
      return typeof value === 'number' && Number.isSafeInteger(value);
    case 'date':
      return dateOf(value) !== undefined;
    case 'wall':
      return wallOf(value) !== undefined;
  }
}

/** An epoch bound inside a joined string: its digits, read as a number. */
const EPOCH_TEXT = /^-?(0|[1-9][0-9]*)$/;
export const epochFromText = (text: string): number | undefined =>
  EPOCH_TEXT.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : undefined;
