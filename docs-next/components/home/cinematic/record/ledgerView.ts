/**
 * What the record's header shows at a point of the film, as plain data: which lines are on it, which of them are still
 * being written (staged: their step has not committed), which are written, which the check has ticked and which it is
 * reading now, and how many older lines sit above the window. A pure function of the cursor `p`, so the header can run
 * backwards with the film; the DOM (ledger.ts) only draws what this says.
 */
import type { Mark } from '../look/palette';
import type { Moment } from './timing';

/** When the check ticks a line, and what its tick says. */
export interface Tick {
  readonly at: number;
  readonly mark: Mark;
}

/** One line on the header. */
export interface LedgerLine {
  /** Its place in the record. */
  readonly i: number;
  /** `pending` from the moment it is written until its step commits and its light reaches the header; then `written`. */
  readonly state: 'pending' | 'written';
  /** Just written: it says so for a moment. */
  readonly fresh: boolean;
  /** The check's tick, once the check has read it. */
  readonly ticked: Mark | null;
  /** The check is reading it now. */
  readonly reading: boolean;
}

export interface LedgerView {
  /** The lines in the window, in the record's order. */
  readonly lines: readonly LedgerLine[];
  /** Lines on the record but out of the window: above it, and (while it follows the check) below it. */
  readonly older: number;
  readonly newer: number;
  /** Every line on the record so far (pending ones too). */
  readonly total: number;
}

/** How long a line says it was just written, and how long the check's reading lights it, on the cursor. */
export const FRESH = 0.22;
export const READING = [0.02, 0.035] as const;

/**
 * The header at `p`: a line shows from its `up` (written, staged) and turns `written` at its `land` (its step's commit,
 * plus the moment its light takes to reach the header). `rows` is how many lines the window holds, newest last;
 * `open` shows every line; `focus` (the line the check is reading) is kept in the window, which moves up to it.
 */
export function ledgerView(moments: readonly Moment[], ticks: readonly (Tick | undefined)[], p: number, rows: number, open: boolean, focus?: number): LedgerView {
  const on = moments.flatMap((m, i) => (p >= m.up ? [i] : []));
  const n = Math.max(1, rows);
  const at = focus === undefined ? -1 : on.indexOf(focus);
  const start = open ? 0 : at >= 0 ? Math.min(at, Math.max(0, on.length - n)) : Math.max(0, on.length - n);
  const shown = open ? on : on.slice(start, start + n);
  const lines = shown.map((i): LedgerLine => {
    const m = moments[i]!;
    const tick = ticks[i];
    const written = p >= m.land;
    return {
      i,
      state: written ? 'written' : 'pending',
      fresh: written && p < m.land + FRESH,
      ticked: tick && p >= tick.at ? tick.mark : null,
      reading: !!tick && p >= tick.at - READING[0] && p < tick.at + READING[1],
    };
  });
  return { lines, older: start, newer: on.length - start - shown.length, total: on.length };
}

/** A view as one string: the header redraws only when this changes. */
export const signatureOf = (view: LedgerView, open: boolean) =>
  `${open ? 'o' : 'c'}${view.older}.${view.newer}|${view.lines.map((l) => `${l.i}${l.state[0]}${l.fresh ? 'f' : ''}${l.ticked?.[0] ?? ''}${l.reading ? 'r' : ''}`).join(',')}`;
