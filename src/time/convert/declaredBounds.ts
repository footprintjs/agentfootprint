import {
  isBoundResolution,
  resolutionDigits,
  resolutionNanos,
  resolvedBoundText,
  type BoundResolution,
} from '../boundResolution.js';
import { compareInstants, spellInstant, utcWallMs, type Instant } from '../instant.js';
import type { BoundAs } from '../periodForm.js';
import type { Edge } from '../range.js';
import { wallAt, type ZoneName } from '../zone.js';
import { uniqueInstant } from './calendar.js';

const NANOS_PER_MS = 1_000_000;

function shiftTick(at: Instant, nanos: number): Instant {
  const fraction = at.nanos + nanos;
  const carry = Math.floor(fraction / NANOS_PER_MS);
  return { ms: at.ms + carry, nanos: fraction - carry * NANOS_PER_MS };
}

/** Align on an integer grid without rounding the absolute epoch to a nanosecond number. */
export function alignBound(at: Instant, tick: number, which: 'from' | 'to'): Instant {
  const down =
    tick > NANOS_PER_MS
      ? { ms: Math.floor(at.ms / (tick / NANOS_PER_MS)) * (tick / NANOS_PER_MS), nanos: 0 }
      : { ms: at.ms, nanos: Math.floor(at.nanos / tick) * tick };
  return which === 'to' && compareInstants(down, at) < 0 ? shiftTick(down, tick) : down;
}

function spellResolved(
  at: Instant,
  offset: number,
  resolution: BoundResolution,
): string | undefined {
  const text = spellInstant(at, offset);
  if (text === undefined) return undefined;
  const digits = resolutionDigits(resolution);
  if (digits === 0) return text;
  const zone = text.endsWith('Z') ? text.length - 1 : text.length - 6;
  const fraction = text.slice(20, zone).padEnd(digits, '0');
  return text.slice(0, 19) + '.' + fraction + text.slice(zone);
}

export function writeResolvedBound(
  instant: Instant,
  which: 'from' | 'to',
  as: BoundAs,
  edge: Edge,
  resolution: BoundResolution,
  offsetMinutes: number,
  zone: ZoneName | undefined,
): string | undefined {
  if (!isBoundResolution(resolution)) return undefined;
  const tick = resolutionNanos(resolution);
  const aligned = alignBound(instant, tick, which);
  const at = which === 'to' && edge === 'inclusive' ? shiftTick(aligned, -tick) : aligned;
  if (as === 'iso') return spellResolved(at, offsetMinutes, resolution);
  if (as !== 'wall' || zone === undefined) return undefined;
  const wall = wallAt(zone, at.ms);
  if (uniqueInstant(wall, zone) !== at.ms) return undefined;
  const localMs = utcWallMs(
    wall.year,
    wall.month,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second ?? 0,
    wall.millisecond,
  );
  return spellResolved({ ms: localMs, nanos: at.nanos }, 0, resolution)?.slice(0, -1);
}

export function readResolvedBound(
  value: unknown,
  as: BoundAs,
  resolution: BoundResolution,
  inclusive: boolean,
  zone: ZoneName | undefined,
): Instant | undefined {
  const text = resolvedBoundText(value, as, resolution);
  if (text === undefined) return undefined;
  const tick = resolutionNanos(resolution);
  // Grid alignment is checked in the written civil fields before resolving the zone.
  // A shorter spelling still advances by the declared tick when read as an inclusive end.
  if (compareInstants(alignBound(text, tick, 'from'), text) !== 0) return undefined;
  const ms =
    as === 'iso'
      ? text.ms
      : zone === undefined
      ? undefined
      : uniqueInstant(wallAt('UTC', text.ms), zone);
  if (ms === undefined) return undefined;
  const at = { ms, nanos: text.nanos };
  return inclusive ? shiftTick(at, tick) : at;
}
