/**
 * The record as a header over the film: one panel at the top of the stage, always on screen, that fills as the film
 * moves. A line shows as `pending` (dotted, hatched, "being written") from the moment its step writes it until the step
 * commits and its light reaches the header; then it is `written`. Every line keeps who it came from on its badge; quoted
 * words (a model's) are dashed and dimmer; a line that holds an outcome carries its mark; a line the check read gets
 * the check's tick. The window holds the newest lines and counts the older ones, which a button opens. Open (the
 * ending, or the button), the panel lies over the film and the film steps back behind it (`has-cl-open` on the stage,
 * which ledger.css dims); the camera keeps fitting the scene below the closed panel, so nothing moves under it.
 *
 * HTML over the canvas, drawn in the site's own colours (ledger.css, imported here, reads the theme's tokens), so it
 * follows the site's theme by itself. What it shows at a point of the film is `ledgerView`'s, a pure function of the cursor; the
 * DOM changes only when that changes.
 */
import { GLYPH, type Mark } from '../look/palette';
/* the header's look loads with it, in the film's late chunk: nothing on the page needs it before the film runs */
import './ledger.css';
import { ledgerView, signatureOf, type Tick } from './ledgerView';
import type { Moment } from './timing';

/** One line of the record, as the header shows it. */
export interface LedgerRow {
  readonly id: string;
  /** Who it came from: its badge's colour (`data-from` in ledger.css). */
  readonly from: string;
  readonly badge: string;
  /** Someone's words, not evidence (a model's): dashed and dimmer. */
  readonly quoted: boolean;
  readonly text: string;
  readonly mark: Mark | null;
  /**
   * The check does not read this line: it carries a small mark that says why (in full and short, for a phone), and
   * the check never lights or ticks it.
   */
  readonly unread?: UnreadMark;
}

/** Why the check does not read a line, in full and short (a phone). */
export interface UnreadMark {
  readonly long: string;
  readonly short: string;
}

/** The header's own words, from the page. */
export interface LedgerWords {
  readonly title: string;
  readonly by: string;
  readonly pending: string;
  readonly written: string;
  /** Before the first line: what will write it. */
  readonly empty: string;
  readonly lines: (n: number) => string;
  /** The button that opens the lines out of the window. */
  readonly older: (n: number) => string;
  readonly fewer: string;
  readonly marks: Readonly<Record<Mark, string>>;
  /** The check's tick, in a word beside its glyph ("checked"), and in full for its title. */
  readonly tick: (mark: Mark) => string;
  readonly ticked: (mark: Mark) => string;
}

/** What the page says about a frame besides the cursor. */
export interface LedgerFrame {
  /** How many lines the window holds. */
  readonly rows: number;
  /** Show every line (the check's verdict, the ending). */
  readonly open: boolean;
  /** How much each line is lit (the standing's reasons point at it), 0 to 1. */
  readonly lit: (i: number) => number;
  /** Show the foot (the page's standing). */
  readonly foot: boolean;
  /** The line the check is reading: the window keeps it in view. */
  readonly focus?: number;
}

/** A point on the stage, in CSS pixels from its top left. */
export interface StagePoint {
  readonly x: number;
  readonly y: number;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export class Ledger {
  readonly root: HTMLElement;
  /** Under the lines: the page puts its standing here. */
  readonly foot: HTMLElement;
  /** The last line: what the record holds that the header does not show (`setNote`). */
  private readonly note: HTMLElement;
  private readonly list: HTMLOListElement;
  private readonly empty: HTMLLIElement;
  private readonly count: HTMLElement;
  private readonly more: HTMLButtonElement;
  private items: { readonly li: HTMLLIElement; readonly state: HTMLElement; readonly tick: HTMLElement; readonly unread: boolean }[] = [];
  private moments: readonly Moment[] = [];
  private ticks: readonly (Tick | undefined)[] = [];
  private sig = '';
  private lit = '';
  /** The reader opened every line with the button. */
  private asked = false;
  private olderNow = 0;
  /** Where the panel's rows and bottom are: read from the layout only after the DOM changed. */
  private places: { readonly bottom: number; readonly rows: Map<number, StagePoint & { readonly w: number }> } | null = null;
  private last: { p: number; frame: LedgerFrame } | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly words: LedgerWords,
  ) {
    this.root = el('section', 'cl');
    this.root.setAttribute('aria-label', words.title);
    const head = el('header', 'cl-head');
    const title = el('span', 'cl-title', words.title);
    const by = el('span', 'cl-by', words.by);
    this.count = el('span', 'cl-count');
    this.more = el('button', 'cl-more');
    this.more.type = 'button';
    this.more.hidden = true;
    this.more.addEventListener('click', this.toggle);
    head.append(title, by, this.count, this.more);
    this.list = el('ol', 'cl-rows');
    this.empty = el('li', 'cl-empty', words.empty);
    this.foot = el('div', 'cl-foot');
    this.foot.hidden = true;
    this.note = el('p', 'cl-note');
    this.note.hidden = true;
    this.root.append(head, this.list, this.foot, this.note);
    host.append(this.root);
  }

  private toggle = () => {
    this.asked = !this.asked;
    this.sig = '';
    if (this.last) this.draw(this.last.p, this.last.frame);
  };

  /** The footnote under the lines: what the record holds that the header does not show. Empty hides it. */
  setNote(text: string) {
    this.note.textContent = text;
    this.note.title = text;
    this.note.hidden = !text;
    this.places = null;
  }

  /** Puts a run's lines on the header, with when each is written and lands, and the check's ticks. */
  write(rows: readonly LedgerRow[], moments: readonly Moment[], ticks: readonly (Tick | undefined)[]) {
    this.moments = moments;
    this.ticks = ticks;
    this.asked = false;
    this.sig = '';
    this.lit = '';
    this.list.replaceChildren(this.empty);
    this.items = rows.map((row) => {
      const li = el('li', 'cl-row');
      li.dataset.from = row.from;
      if (row.quoted) li.dataset.quoted = '';
      li.title = row.text;
      const badge = el('span', 'cl-badge', row.badge);
      const text = el('span', 'cl-text', row.text);
      const state = el('span', 'cl-state');
      li.append(badge, text, state);
      if (row.unread) {
        li.dataset.unread = '';
        const unread = el('span', 'cl-unread');
        unread.title = row.unread.long;
        unread.append(el('span', 'cl-unread-long', row.unread.long), el('span', 'cl-unread-short', row.unread.short));
        li.append(unread);
      }
      if (row.mark) {
        const mark = el('span', 'cl-mark', GLYPH[row.mark]);
        mark.dataset.mark = row.mark;
        mark.title = this.words.marks[row.mark];
        li.append(mark);
      }
      const tick = el('span', 'cl-tick');
      li.append(tick);
      this.list.append(li);
      return { li, state, tick, unread: !!row.unread };
    });
    this.places = null;
  }

  /** The header at `p`. */
  draw(p: number, frame: LedgerFrame) {
    this.last = { p, frame };
    const open = frame.open || this.asked;
    const view = ledgerView(this.moments, this.ticks, p, frame.rows, open, frame.focus);
    const sig = `${signatureOf(view, open)}|${frame.foot ? 'F' : ''}`;
    if (sig !== this.sig) {
      this.sig = sig;
      const shown = new Set(view.lines.map((l) => l.i));
      this.items.forEach(({ li }, i) => (li.hidden = !shown.has(i)));
      for (const line of view.lines) {
        const { li, state, tick, unread } = this.items[line.i]!;
        li.dataset.state = line.state;
        li.toggleAttribute('data-fresh', line.fresh);
        /* the check never reads a line it does not read */
        li.toggleAttribute('data-reading', line.reading && !unread);
        state.textContent = line.state === 'pending' ? this.words.pending : line.fresh ? this.words.written : '';
        if (line.ticked && !unread) {
          tick.dataset.tick = line.ticked;
          tick.replaceChildren(el('b', '', GLYPH[line.ticked]), el('span', '', this.words.tick(line.ticked)));
          tick.title = this.words.ticked(line.ticked);
        } else {
          delete tick.dataset.tick;
          tick.textContent = '';
          tick.title = '';
        }
      }
      this.empty.hidden = view.total > 0;
      this.count.textContent = view.total ? this.words.lines(view.total) : '';
      const out = view.older + view.newer;
      this.olderNow = out;
      this.more.hidden = frame.open || (!this.asked && out === 0);
      this.more.textContent = this.asked ? this.words.fewer : this.words.older(out);
      this.more.setAttribute('aria-expanded', String(this.asked));
      this.root.classList.toggle('is-open', open);
      this.host.classList.toggle('has-cl-open', open);
      this.root.style.setProperty('--cl-window', String(Math.max(1, frame.rows)));
      this.foot.hidden = !frame.foot;
      this.places = null;
    }
    /* how much the standing's reasons light each line: written as a number, only when it changes */
    const lit = this.items.map(({ unread }, i) => (unread ? 0 : Math.round(frame.lit(i) * 20) / 20));
    const litSig = lit.join(',');
    if (litSig !== this.lit) {
      this.lit = litSig;
      this.items.forEach(({ li }, i) => {
        if (lit[i]! > 0) li.style.setProperty('--lit', String(lit[i]));
        else li.style.removeProperty('--lit');
        li.toggleAttribute('data-lit', lit[i]! > 0);
      });
    }
  }

  /** Lines out of the window right now. */
  get older(): number {
    return this.olderNow;
  }

  private measure() {
    if (this.places) return this.places;
    const base = this.host.getBoundingClientRect();
    const panel = this.root.getBoundingClientRect();
    const rows = new Map<number, StagePoint & { w: number }>();
    this.items.forEach(({ li }, i) => {
      if (li.hidden) return;
      const r = li.getBoundingClientRect();
      /* a row scrolled out of the open list has no place */
      if (r.bottom < panel.top || r.top > panel.bottom) return;
      rows.set(i, { x: r.left - base.left, y: r.bottom - base.top, w: r.width });
    });
    this.places = { bottom: panel.bottom - base.top, rows };
    return this.places;
  }

  /** The panel's bottom edge on the stage, in CSS pixels. */
  bottom(): number {
    return this.measure().bottom;
  }

  /** Line `i`'s bottom edge, `along` (0 its left, 1 its right) its width, on the stage; null when it is not shown. */
  rowAt(i: number, along = 0.5): StagePoint | null {
    const row = this.measure().rows.get(i);
    return row ? { x: row.x + row.w * along, y: row.y } : null;
  }

  /**
   * Where the panel's bottom edge is with a full window of `rows` lines, closed, for the camera, which fits the scene
   * below it: read once (a resize, a new run) by laying the panel out that way, then put back. Open, the panel lies over
   * the film instead of pushing it down.
   */
  closedBottom(rows: number): number {
    if (!this.moments.length) return this.bottom();
    const keep = this.last;
    const asked = this.asked;
    this.asked = false;
    this.sig = '';
    this.draw(Infinity, { rows, open: false, lit: () => 0, foot: false });
    this.places = null;
    const bottom = this.bottom();
    this.asked = asked;
    this.sig = '';
    this.last = keep;
    if (keep) this.draw(keep.p, keep.frame);
    this.places = null;
    return bottom;
  }

  destroy() {
    this.more.removeEventListener('click', this.toggle);
    this.host.classList.remove('has-cl-open');
    this.root.remove();
  }
}
