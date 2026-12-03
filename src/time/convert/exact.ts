import type { ConvertContext, WindowToConvert } from '../convert.js';
import { hasBoundResolution, needsZone, type BoundAs, type PeriodForm } from '../periodForm.js';
import { wallAt, type ZoneName } from '../zone.js';
import { formZone, writeBound } from './bounds.js';
import { midnightOf, nextDay, spellDate } from './calendar.js';
import { absoluteOf, msOf } from './instants.js';
import { lookbackInto } from './lookback.js';
import { adjacentInstant } from '../windowEndpoint.js';
import {
  compareInstants,
  instantOf,
  shiftInstant,
  spellInstant,
  type InstantText,
  type ParsedInstant,
} from '../instant.js';

import { AXIS_UNITS, durationMs } from '../duration.js';
import type { Edge, TimeRange } from '../range.js';
import type { BoundResolution } from '../boundResolution.js';
import { alignBound, writeResolvedBound } from './declaredBounds.js';

type BoundForm = Extract<PeriodForm, { kind: 'bounds' | 'joined' | 'object' }>;
interface BoundWire {
  readonly value: string | number;
  readonly rounded: boolean;
}

const isAbsoluteBound = (as: BoundAs): boolean =>
  as === 'iso' || as === 'epoch-ms' || as === 'epoch-s';

function writeIso(value: InstantText | undefined, utc: boolean) {
  if (value === undefined) return undefined;
  const at = instantOf(value, 'strict');
  if (at === undefined) return undefined;
  const text = utc ? spellInstant(at, 0) : value;
  return text === undefined ? undefined : { value: text, rounded: false };
}

/**
 * A confirmed cutoff as an INCLUSIVE ISO end: the last instant inside on the grid the cutoff
 * sits on — one second before a whole-second cutoff, one millisecond before a millisecond one
 * (the wire law tools were built against, `bounds.ts` · `writeBound`). A cutoff written past
 * the millisecond keeps its exact neighbour, which no coarser grid can name; when that
 * neighbour lands on a grid point the read is a grid step wider, and the write says `rounded`.
 */
function inclusiveIsoEnd(cutoff: InstantText, utc: boolean) {
  const at = instantOf(cutoff, 'strict');
  if (at === undefined) return undefined;
  if (at.nanos !== 0) {
    // One nanosecond past a grid point (an inclusive control point): the neighbour IS that grid
    // point, which a tool reads through its whole second — wider than the window, so not exact.
    const neighbour = adjacentInstant(cutoff, -1);
    const written = writeIso(neighbour, utc);
    const onGrid = neighbour !== undefined && instantOf(neighbour, 'strict')?.nanos === 0;
    return written === undefined ? undefined : { value: written.value, rounded: onGrid };
  }
  const ms = at.ms - (at.ms % 1000 === 0 ? 1_000 : 1);
  const text = spellInstant({ ms, nanos: 0 }, utc ? 0 : at.offsetMinutes);
  return text === undefined ? undefined : { value: text, rounded: false };
}

/** A form that can carry both absolute bounds of a frozen look-back. */
function supportsFrozenLookback(form: PeriodForm): boolean {
  switch (form.kind) {
    case 'bounds':
      return isAbsoluteBound(form.from.as) && isAbsoluteBound(form.to.as);
    case 'joined':
    case 'object':
      return isAbsoluteBound(form.as);
    case 'day':
    case 'lookback':
      return false;
  }
}

/** One form's exact values for a window, or `undefined` when the form does not hold it exactly. */
function convertOne(
  window: WindowToConvert,
  form: PeriodForm,
  ctx: ConvertContext,
):
  | {
      readonly values: Record<string, unknown>;
      readonly rounded: boolean;
      readonly requested?: TimeRange;
    }
  | undefined {
  if (form.kind === 'lookback') {
    const sent = lookbackInto(window, form, ctx);
    return sent === undefined
      ? undefined
      : { values: { [form.argument]: sent.value }, rounded: sent.rounded };
  }
  const zone = formZone(form, ctx);
  if (needsZone(form) && zone === undefined) return undefined;
  const zoneValue: Record<string, unknown> =
    'zone' in form && form.zone !== undefined ? { [form.zone.argument]: ctx.zone } : {};
  const span = absoluteOf(window, ctx.now);
  if (form.kind === 'day') {
    if (span === undefined) return undefined;
    const [from, to] = span;
    const z = zone as ZoneName;
    const wall = wallAt(z, from.ms);
    const date = { year: wall.year, month: wall.month, day: wall.day };
    if (midnightOf(date, z) !== from.ms || midnightOf(nextDay(date), z) !== to.ms) return undefined;
    return { values: { [form.argument]: spellDate(date), ...zoneValue }, rounded: false };
  }
  const fromAs = form.kind === 'bounds' ? form.from.as : form.as;
  const toAs = form.kind === 'bounds' ? form.to.as : form.as;
  // `bounds` / `object` declare their edge (TQ18); only a `joined` form (the sugar's) defaults.
  const edge =
    form.kind === 'joined'
      ? form.edge ?? 'inclusive'
      : form.kind === 'bounds'
      ? form.to.edge
      : form.edge;
  if (hasBoundResolution(form)) {
    return convertResolved(window, form, ctx, edge, zone, zoneValue);
  }
  const exactFrom = window.endpoint !== undefined && fromAs === 'iso';
  const exactTo = window.endpoint !== undefined && toAs === 'iso';
  const utc = window.freezeLookback === true;
  // The other bound may be fractional ISO and prevent a millisecond pair.
  const from = span?.[0] ?? (exactTo ? msOf(window.range.from) : undefined);
  const to = span?.[1] ?? (exactFrom ? msOf(window.range.to) : undefined);
  const a = exactFrom
    ? writeIso(window.range.from, utc)
    : from === undefined
    ? undefined
    : writeBound(from, 'from', fromAs, 'inclusive', zone);
  const b = exactTo
    ? edge === 'exclusive'
      ? writeIso(window.range.to, utc)
      : inclusiveIsoEnd(window.range.to, utc)
    : to === undefined
    ? undefined
    : writeBound(to, 'to', toAs, edge, zone);
  return packBounds(form, a, b, zoneValue);
}

function packBounds(
  form: BoundForm,
  a: BoundWire | undefined,
  b: BoundWire | undefined,
  zoneValue: Record<string, unknown>,
) {
  if (a === undefined || b === undefined) return undefined;
  const rounded = a.rounded || b.rounded;
  switch (form.kind) {
    case 'bounds':
      return {
        values: { [form.from.argument]: a.value, [form.to.argument]: b.value, ...zoneValue },
        rounded,
      };
    case 'joined':
      return {
        values: { [form.argument]: `${a.value}${form.joiner}${b.value}`, ...zoneValue },
        rounded,
      };
    case 'object':
      return {
        values: {
          [form.argument]: { [form.keys.from]: a.value, [form.keys.to]: b.value },
          ...zoneValue,
        },
        rounded,
      };
  }
}

function writeMixedBound(
  at: ParsedInstant,
  text: InstantText,
  as: BoundAs,
  resolution: BoundResolution | undefined,
  which: 'from' | 'to',
  edge: Edge,
  utc: boolean,
  zone: ZoneName | undefined,
  precise: boolean,
): BoundWire | undefined {
  const offsetMinutes = utc ? 0 : at.offsetMinutes;
  if (resolution !== undefined) {
    const value = writeResolvedBound(at, which, as, edge, resolution, offsetMinutes, zone);
    return value === undefined ? undefined : { value, rounded: false };
  }
  if (as === 'iso' && precise) {
    return which === 'to' && edge === 'inclusive'
      ? inclusiveIsoEnd(text, utc)
      : writeIso(text, utc);
  }
  if (as === 'epoch-ms' || as === 'epoch-s') {
    const aligned = alignBound(at, as === 'epoch-ms' ? 1_000_000 : 1_000_000_000, which);
    return writeBound({ ms: aligned.ms, offsetMinutes }, which, as, edge, zone);
  }
  return at.nanos === 0
    ? writeBound({ ms: at.ms, offsetMinutes }, which, as, edge, zone)
    : undefined;
}

/** The actual absolute target of a length at the conversion clock, or the requested bounds. */
function resolvedTarget(window: WindowToConvert, now: InstantText): TimeRange | undefined {
  if (window.lookback === undefined || window.freezeLookback === true) return window.range;
  const end = instantOf(now, 'strict');
  const length = durationMs(window.lookback, AXIS_UNITS);
  if (end === undefined || length === undefined) return undefined;
  const from = spellInstant(shiftInstant(end, -length), end.offsetMinutes);
  return from === undefined ? undefined : { from, to: now };
}

/** Write a declared form. Its authority to claim an interval comes from the shared reader. */
function convertResolved(
  window: WindowToConvert,
  form: BoundForm,
  ctx: ConvertContext,
  edge: Edge,
  zone: ZoneName | undefined,
  zoneValue: Record<string, unknown>,
) {
  const requested = resolvedTarget(window, ctx.now);
  if (requested === undefined) return undefined;
  const start = instantOf(requested.from, 'strict');
  const stop = instantOf(requested.to, 'strict');
  if (start === undefined || stop === undefined || compareInstants(start, stop) >= 0)
    return undefined;
  const utc = window.freezeLookback === true;
  const precise = window.endpoint !== undefined;
  const lower = form.kind === 'bounds' ? form.from : form;
  const upper = form.kind === 'bounds' ? form.to : form;
  const a = writeMixedBound(
    start,
    requested.from,
    lower.as,
    lower.resolution,
    'from',
    'inclusive',
    utc,
    zone,
    precise,
  );
  const b = writeMixedBound(
    stop,
    requested.to,
    upper.as,
    upper.resolution,
    'to',
    edge,
    utc,
    zone,
    precise,
  );
  const packed = packBounds(form, a, b, zoneValue);
  return packed === undefined ? undefined : { ...packed, requested };
}

export { convertOne, supportsFrozenLookback };
