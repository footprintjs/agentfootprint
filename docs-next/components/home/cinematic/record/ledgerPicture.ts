/**
 * The record's header as a picture, for the stills a reader with reduced motion sees: the same lines at the same point
 * of the film (`ledgerView`, the header's own view), painted on a 2D canvas over the frame, in the site's theme colours
 * read from its tokens. The live film has the HTML header (ledger.ts); a still is a canvas off the page, so it paints
 * the same data instead. `pictureLayout` and `fitText` are plain arithmetic, tested on their own.
 */
import { GLYPH, type Mark } from '../look/palette';
import type { LedgerRow, LedgerWords } from './ledger';
import type { LedgerView } from './ledgerView';

/** Where the panel and its lines go on a still `W` CSS pixels wide, with a window of `rows` lines. */
export interface PictureLayout {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly pad: number;
  /** The head line (title, by whom, the count). */
  readonly head: number;
  /** One line's height, and the gap under it. */
  readonly row: number;
  readonly gap: number;
  readonly font: number;
  /** The footnote line's height under the lines (0: none). */
  readonly note: number;
  /**
   * A phone: someone's words (a quoted line) are not cut short beside the badge, they take a second line of their own
   * under the badge and the marks, as the live header does. Lines are tall enough for two.
   */
  readonly split: boolean;
  /** The panel's bottom edge: the camera fits the scene below it. */
  readonly bottom: number;
}

export function pictureLayout(W: number, portrait: boolean, rows: number, note = false): PictureLayout {
  const margin = portrait ? 10 : 14;
  const pad = portrait ? 7 : 9;
  const head = portrait ? 20 : 24;
  const row = portrait ? 32 : 26;
  const gap = 4;
  const lines = Math.max(1, rows);
  const y = margin;
  const noteH = note ? (portrait ? 14 : 16) : 0;
  const bottom = y + pad + head + lines * row + (lines - 1) * gap + noteH + pad;
  return { x: margin, y, w: W - margin * 2, pad, head, row, gap, font: portrait ? 11 : 12.5, note: noteH, split: portrait, bottom };
}

/** The bottom edge of the `k`th line in the window (0 the top one), `along` (0 its left, 1 its right) its width. */
export function pictureRowAt(at: PictureLayout, k: number, along = 0.5): { readonly x: number; readonly y: number } {
  const [left, right] = [at.x + at.pad, at.x + at.w - at.pad];
  return { x: left + (right - left) * along, y: at.y + at.pad + at.head + k * (at.row + at.gap) + at.row - 2 };
}

/**
 * `text` cut to fit `width` (as `measure` measures it), ending in an ellipsis when cut: the longest start that fits,
 * found by halving, so a long line costs a few measures, not one per letter.
 */
export function fitText(text: string, width: number, measure: (s: string) => number): string {
  if (measure(text) <= width) return text;
  const dots = '…';
  if (measure(dots) > width) return '';
  let [lo, hi] = [0, text.length];
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(text.slice(0, mid).trimEnd() + dots) <= width) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo).trimEnd() + dots;
}

/** The theme's colours the picture uses (the same tokens as ledger.css). */
export interface PictureInk {
  readonly panel: string;
  readonly row: string;
  readonly edge: string;
  readonly strong: string;
  readonly fg: string;
  readonly muted: string;
  readonly yellow: string;
  readonly yellowDark: string;
  readonly yellowInk: string;
  readonly green: string;
  readonly red: string;
  readonly amber: string;
  readonly blue: string;
  readonly font: string;
}

/** The colours from the element's computed style (the film's root, where the theme's and the stage's tokens are). */
export function inkOf(el: Element): PictureInk {
  const css = getComputedStyle(el);
  const token = (name: string, or: string) => css.getPropertyValue(name).trim() || or;
  return {
    panel: token('--bg-elev', '#141416'),
    row: token('--bg-alt', '#1c1c1f'),
    edge: token('--border', '#262628'),
    strong: token('--border-strong', '#3a3a3d'),
    fg: token('--fg', '#fafafa'),
    muted: token('--fg-muted', '#a1a1a1'),
    yellow: token('--yellow', '#ffc700'),
    yellowDark: token('--yellow-dark', '#e6b400'),
    yellowInk: token('--s-yellow-ink', '#ffd333'),
    green: token('--s-green', '#4ade80'),
    red: token('--s-red', '#f87171'),
    amber: token('--s-amber', '#fbbf24'),
    blue: token('--s-blue', '#60a5fa'),
    font: css.fontFamily || 'system-ui, sans-serif',
  };
}

/** A badge's fill and its text, by who the line came from (as ledger.css's `data-from`). */
function badgeInk(from: string, ink: PictureInk): { fill: Paint | null; text: string; edge?: string; dashed?: boolean } {
  if (from === 'framework') return { fill: [ink.yellow, 1], text: '#18181b' };
  if (from === 'app') return { fill: [ink.blue, 0.16], text: ink.blue };
  if (from === 'tool' || from === 'tool-declaration') return { fill: [ink.green, 0.16], text: ink.green };
  if (from === 'verifier') return { fill: [ink.yellow, 0.22], text: ink.yellowInk };
  if (from === 'model') return { fill: null, text: ink.muted, edge: ink.muted, dashed: true };
  return { fill: [ink.panel, 1], text: ink.fg, edge: ink.strong };
}

/** A colour and how much of it covers what is under it. */
type Paint = readonly [color: string, alpha: number];

/** Fills the current path with `paint` (a token's colour at an alpha: the canvas mixes it, as color-mix does in CSS). */
function fill(pen: CanvasRenderingContext2D, [color, alpha]: Paint) {
  pen.globalAlpha = alpha;
  pen.fillStyle = color;
  pen.fill();
  pen.globalAlpha = 1;
}

function roundRect(pen: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  pen.beginPath();
  pen.roundRect(x, y, w, h, r);
}

/**
 * Paints the header at `scale` device pixels per CSS pixel: the panel with its gold top edge, the head line, and each
 * line of `view` as the live header draws it (pending: dotted gold edge, muted text, "being written"; written: filled;
 * quoted: dashed and italic; its mark, and the check's tick).
 */
export function paintLedger(
  pen: CanvasRenderingContext2D,
  scale: number,
  at: PictureLayout,
  view: LedgerView,
  rows: readonly LedgerRow[],
  words: LedgerWords,
  ink: PictureInk,
  note = '',
) {
  pen.save();
  pen.scale(scale, scale);
  pen.textBaseline = 'middle';
  const font = (size: number, weight = 400, italic = false) => `${italic ? 'italic ' : ''}${weight} ${size}px ${ink.font}`;
  /* the panel */
  roundRect(pen, at.x, at.y, at.w, at.bottom - at.y, 10);
  fill(pen, [ink.panel, 0.94]);
  pen.strokeStyle = ink.edge;
  pen.lineWidth = 1;
  pen.stroke();
  pen.save();
  pen.clip();
  pen.fillStyle = ink.yellow;
  pen.fillRect(at.x, at.y, at.w, 2);
  pen.restore();
  /* the head: title, by whom, how many lines */
  const left = at.x + at.pad;
  const right = at.x + at.w - at.pad;
  const headY = at.y + at.pad + at.head / 2 - 2;
  pen.font = font(at.font + 1, 750);
  pen.fillStyle = ink.fg;
  pen.textAlign = 'left';
  pen.fillText(words.title, left, headY);
  const titleW = pen.measureText(words.title).width;
  pen.font = font(at.font - 1);
  pen.fillStyle = ink.muted;
  const count = view.total ? words.lines(view.total) : '';
  pen.textAlign = 'right';
  pen.fillText(count, right, headY);
  const countW = pen.measureText(count).width;
  pen.textAlign = 'left';
  pen.fillText(fitText(words.by, right - countW - 12 - (left + titleW + 8), (s) => pen.measureText(s).width), left + titleW + 8, headY);
  /* the lines */
  let y = at.y + at.pad + at.head;
  if (!view.lines.length) {
    pen.font = font(at.font, 400, true);
    pen.fillStyle = ink.muted;
    pen.fillText(fitText(words.empty, right - left, (s) => pen.measureText(s).width), left + 2, y + at.row / 2);
  }
  for (const line of view.lines) {
    const row = rows[line.i];
    if (!row) continue;
    const h = at.row - 2;
    /* a phone's quoted line: badge and marks on its first line, the words under them across the whole width */
    const split = at.split && row.quoted;
    const mid = split ? y + 9 : y + h / 2;
    const pending = line.state === 'pending';
    roundRect(pen, left, y, right - left, h, 7);
    if (!pending && !row.quoted) {
      fill(pen, [ink.row, 1]);
      if ((line.reading || line.ticked) && !row.unread) fill(pen, [ink.yellow, 0.14]);
    } else if (pending) fill(pen, [ink.yellow, 0.08]);
    pen.setLineDash(pending ? [1.5, 3] : row.quoted ? [4, 3] : []);
    pen.lineWidth = pending ? 1.5 : 1;
    pen.strokeStyle = pending || line.fresh || (line.reading && !row.unread) ? ink.yellowDark : row.quoted ? ink.strong : ink.edge;
    pen.stroke();
    pen.setLineDash([]);
    /* its badge */
    let x = left + 7;
    pen.font = font(at.font - 2.5, 750);
    const badge = badgeInk(row.from, ink);
    const bw = pen.measureText(row.badge).width + 12;
    const bh = split ? 15 : Math.min(h - 8, 16);
    roundRect(pen, x, mid - bh / 2, bw, bh, bh / 2);
    if (badge.fill) fill(pen, badge.fill);
    if (badge.edge) {
      pen.setLineDash(badge.dashed ? [2, 2] : []);
      pen.strokeStyle = badge.edge;
      pen.stroke();
      pen.setLineDash([]);
    }
    pen.fillStyle = badge.text;
    pen.fillText(row.badge, x + 6, mid + 0.5);
    x += bw + 8;
    /* the right end: the check's tick, the line's mark, "being written" */
    let end = right - 7;
    if (line.ticked && !row.unread) end = paintTick(pen, end, mid, line.ticked, ink, font(at.font - 2, 800)) - 6;
    if (row.mark) end = paintMark(pen, end, mid, row.mark, ink, font(at.font - 3, 850)) - 6;
    if (row.unread) end = paintUnread(pen, end, mid, row.unread.short, ink, font(at.font - 2.5)) - 6;
    if (pending) {
      pen.font = font(at.font - 2, 650);
      const said = words.pending;
      const sw = pen.measureText(said).width;
      pen.fillStyle = ink.yellowInk;
      pen.textAlign = 'right';
      pen.fillText(said, end, mid);
      pen.textAlign = 'left';
      pen.beginPath();
      pen.arc(end - sw - 7, mid, 3, 0, Math.PI * 2);
      fill(pen, [ink.yellowDark, 1]);
      end -= sw + 16;
    }
    /* its words */
    pen.font = font(at.font, 400, row.quoted);
    pen.fillStyle = pending || row.quoted ? ink.muted : ink.fg;
    if (split) pen.fillText(fitText(row.text, right - 7 - (left + 9), (s) => pen.measureText(s).width), left + 9, y + h - 8);
    else pen.fillText(fitText(row.text, end - x, (s) => pen.measureText(s).width), x, mid);
    y += at.row + at.gap;
  }
  /* the footnote: what the record holds that these lines do not show, on one line */
  if (note && at.note) {
    pen.font = font(at.font - 1.5);
    pen.fillStyle = ink.muted;
    pen.fillText(fitText(note, right - left, (s) => pen.measureText(s).width), left + 2, at.bottom - at.pad - at.note / 2);
  }
  pen.restore();
}

/** The check's tick, a filled pill with its glyph, ending at `end`; returns where it starts. */
function paintTick(pen: CanvasRenderingContext2D, end: number, mid: number, mark: Mark, ink: PictureInk, font: string): number {
  pen.font = font;
  const w = pen.measureText(GLYPH[mark]).width + 12;
  roundRect(pen, end - w, mid - 8, w, 16, 8);
  fill(pen, [mark === 'fail' ? ink.red : ink.green, 1]);
  pen.fillStyle = '#ffffff';
  pen.textAlign = 'center';
  pen.fillText(GLYPH[mark], end - w / 2, mid + 0.5);
  pen.textAlign = 'left';
  return end - w;
}

/** The quiet mark on a line the check does not read, a dashed pill, ending at `end`; returns where it starts. */
function paintUnread(pen: CanvasRenderingContext2D, end: number, mid: number, said: string, ink: PictureInk, font: string): number {
  pen.font = font;
  const w = pen.measureText(said).width + 12;
  roundRect(pen, end - w, mid - 7.5, w, 15, 7.5);
  pen.setLineDash([2, 2]);
  pen.strokeStyle = ink.strong;
  pen.lineWidth = 1;
  pen.stroke();
  pen.setLineDash([]);
  pen.fillStyle = ink.muted;
  pen.textAlign = 'center';
  pen.fillText(said, end - w / 2, mid + 0.5);
  pen.textAlign = 'left';
  return end - w;
}

/** A line's outcome, an outlined circle with its glyph, ending at `end`; returns where it starts. */
function paintMark(pen: CanvasRenderingContext2D, end: number, mid: number, mark: Mark, ink: PictureInk, font: string): number {
  const r = 7.5;
  const color = mark === 'pass' ? ink.green : mark === 'fail' ? ink.red : ink.amber;
  pen.beginPath();
  pen.arc(end - r, mid, r, 0, Math.PI * 2);
  pen.strokeStyle = color;
  pen.lineWidth = 1.5;
  pen.stroke();
  pen.font = font;
  pen.fillStyle = color;
  pen.textAlign = 'center';
  pen.fillText(GLYPH[mark], end - r, mid + 0.5);
  pen.textAlign = 'left';
  return end - r * 2;
}
