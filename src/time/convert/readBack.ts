import type { BoundResolution } from '../boundResolution.js';
import { durationMs, isDuration, LOOKBACK_UNITS } from '../duration.js';
import type { InstantText } from '../instant.js';
import {
  dateOf,
  hasBoundResolution,
  isPlain,
  needsZone,
  untakenBesides,
  type BoundAs,
  type PeriodForm,
} from '../periodForm.js';
import { lookbackRange, sameRange, type Edge, type TimeRange } from '../range.js';
import type { ZoneName } from '../zone.js';
import { epochOrText, readPeriodBounds, readZone } from './bounds.js';
import { midnightOf, nextDay } from './calendar.js';
import { spanRange } from './instants.js';

/**
 * Whether {@link readBack} cannot read `args` for want of a zone alone — a
 * wall or date form whose zone argument is not in the call yet and no app
 * zone stands in. A caller that finds every bound present and still gets no
 * range tells "the zone is still to come" (this) from "the bounds name no
 * window" (misspelled, a wall time the zone skips, `from` not before `to`).
 */
export function readBackLacksZone(
  args: Readonly<Record<string, unknown>>,
  form: PeriodForm,
  ctx: { readonly appZone?: ZoneName },
): boolean {
  return form.kind !== 'lookback' && needsZone(form) && readZone(args, form, ctx) === undefined;
}

/**
 * The half-open range the arguments of `form` name — the § 3.3 conversion back
 * from each bound — or `undefined` when they do not name one (missing,
 * misspelled, a wall time the zone doubles or skips, `from` not before `to`).
 * A look-back is read at the turn's clock (`lookbackRange`). The range is
 * spelled in UTC: compare it as instants ({@link sameRange}).
 */
export function readBack(
  args: Readonly<Record<string, unknown>>,
  form: PeriodForm,
  ctx: { readonly now: InstantText; readonly appZone?: ZoneName; readonly precise?: true },
): TimeRange | undefined {
  if (form.kind === 'lookback') {
    const value = args[form.argument];
    if (typeof value !== 'string') return undefined;
    const units = form.units ?? LOOKBACK_UNITS;
    if (form.signed && !value.startsWith('-')) return undefined;
    const length = form.signed ? value.slice(1) : value;
    if (!isDuration(length, units) || durationMs(length, units) === undefined) return undefined;
    return lookbackRange(ctx.now, length, units);
  }
  const zone = readZone(args, form, ctx);
  if (needsZone(form) && zone === undefined) return undefined;
  if (form.kind === 'day') {
    if (zone === undefined) return undefined;
    const date = dateOf(args[form.argument]);
    if (date === undefined) return undefined;
    const from = midnightOf(date, zone);
    const to = midnightOf(nextDay(date), zone);
    return from === undefined || to === undefined ? undefined : spanRange(from, to);
  }
  let fromValue: unknown;
  let toValue: unknown;
  let fromAs: BoundAs;
  let toAs: BoundAs;
  let edge: Edge;
  let fromResolution: BoundResolution | undefined;
  let toResolution: BoundResolution | undefined;
  if (form.kind === 'bounds') {
    fromValue = args[form.from.argument];
    toValue = args[form.to.argument];
    fromAs = form.from.as;
    toAs = form.to.as;
    fromResolution = form.from.resolution;
    toResolution = form.to.resolution;
    edge = form.to.edge;
  } else if (form.kind === 'joined') {
    const text = args[form.argument];
    if (typeof text !== 'string') return undefined;
    const halves = text.split(form.joiner);
    if (halves.length !== 2) return undefined;
    fromValue = epochOrText(form.as, halves[0] as string);
    toValue = epochOrText(form.as, halves[1] as string);
    fromAs = toAs = form.as;
    fromResolution = toResolution = form.resolution;
    edge = form.edge ?? 'inclusive';
  } else {
    const object = args[form.argument];
    if (!isPlain(object)) return undefined;
    fromValue = object[form.keys.from];
    toValue = object[form.keys.to];
    fromAs = toAs = form.as;
    fromResolution = toResolution = form.resolution;
    edge = form.edge;
  }
  return readPeriodBounds(
    {
      value: fromValue,
      as: fromAs,
      ...(fromResolution !== undefined && { resolution: fromResolution }),
    },
    { value: toValue, as: toAs, ...(toResolution !== undefined && { resolution: toResolution }) },
    edge,
    zone,
    ctx.precise,
  );
}

/**
 * Recheck the actual period arguments after the tool-argument hooks.
 * An unchosen form may share the selected keys when it agrees on the
 * interval. Sending any alternative-only key would also offer another form.
 */
export function preservesDeclaredInterval(
  args: Readonly<Record<string, unknown>>,
  forms: readonly PeriodForm[],
  selected: number,
  expected: TimeRange | undefined,
  ctx: Parameters<typeof readBack>[2],
): boolean {
  const form = forms[selected];
  if (form === undefined || !hasBoundResolution(form)) return true;
  if (expected === undefined) return false;
  const sent = readBack(args, form, ctx);
  if (sent === undefined || !sameRange(sent, expected)) return false;
  for (const name of untakenBesides(forms, selected)) {
    if (name in args) return false;
  }
  return forms.every((alternative, index) => {
    if (index === selected) return true;
    const interval = readBack(args, alternative, ctx);
    return interval === undefined || sameRange(interval, sent);
  });
}
