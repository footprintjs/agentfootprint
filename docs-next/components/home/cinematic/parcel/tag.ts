/**
 * A parcel's luggage tag: a manila card with a reinforced hole, the kind of message, the message itself as the run
 * holds it (shortened by shorten.ts, never silently: a shortened message gets a stamped mark), its plain reading when
 * the page gives one, and, for a message to the model, what the model sees with it.
 */
import { Card } from '../look/card';
import { MONO, panel, say, wide } from '../look/ink';
import { linesOf, shortened } from './shorten';

const TEXT = 0.068;

/**
 * What is on a tag: the kind of message, the message, and what else the model sees with it (name, value, opt-in).
 * `mark` is the word stamped under a message the tag shows only part of; `plain`, lines saying it in plain words.
 */
export interface Label {
  readonly kind: string;
  readonly message: string;
  readonly ink: string;
  readonly sees?: { readonly title: string; readonly rows: readonly (readonly [string, string, boolean])[]; readonly foot: string };
  readonly mark?: string;
  readonly plain?: readonly string[];
}

const ROW = 0.072;
const STAMP = 0.04;
const PLAIN = 0.056;
const PLAIN_ROW = 0.075;

/** The tag: a manila card with a reinforced hole, the kind of message, the message typed, and what the model sees. */
export function tagCard({ kind, message, ink, sees, mark, plain = [] }: Label): Card {
  const lines = linesOf(message);
  const stamp = mark && shortened(message) ? mark : '';
  const rowsW = sees ? Math.max(wide(sees.title, 0.048, 800), wide(sees.foot, 0.042, 600), ...sees.rows.map(([n, v]) => wide(`${n}  ${v}`, 0.05, 650))) : 0;
  const plainW = Math.max(0, ...plain.map((line) => wide(line, PLAIN, 650)));
  const w = Math.max(...lines.map((line) => wide(line, TEXT, 600, MONO)), wide(kind, 0.05, 800), rowsW, plainW) + 0.3;
  const top = 0.14 + lines.length * 0.095 + (stamp ? 0.07 : 0);
  const extra = (sees ? 0.1 + sees.rows.length * ROW + 0.07 : 0) + (plain.length ? 0.04 + plain.length * PLAIN_ROW : 0);
  const h = top + extra;
  return new Card(w, h, (pen) => {
    pen.beginPath();
    pen.moveTo(0.1, 0.01);
    pen.lineTo(w - 0.02, 0.01);
    pen.lineTo(w - 0.02, h - 0.01);
    pen.lineTo(0.1, h - 0.01);
    pen.lineTo(0.02, h / 2 + 0.06);
    pen.lineTo(0.02, h / 2 - 0.06);
    pen.closePath();
    pen.fillStyle = '#efe2bf';
    pen.fill();
    pen.strokeStyle = 'rgba(120, 90, 40, 0.5)';
    pen.lineWidth = 0.006;
    pen.stroke();
    pen.beginPath();
    pen.arc(0.075, h / 2, 0.026, 0, Math.PI * 2);
    pen.fillStyle = '#d3c296';
    pen.fill();
    pen.beginPath();
    pen.arc(0.075, h / 2, 0.012, 0, Math.PI * 2);
    pen.fillStyle = '#1a1712';
    pen.fill();
    say(pen, kind, 0.15, 0.07, 0.05, ink, 800);
    lines.forEach((line, i) => say(pen, line, 0.15, 0.155 + i * 0.095, TEXT, '#2b2620', 600, { face: MONO }));
    /* the mark: a small stamped box, so a cut is never read as the whole message */
    if (stamp) {
      const y = 0.14 + lines.length * 0.095 + 0.025;
      panel(pen, 0.15, y - 0.028, wide(stamp, STAMP, 750) + 0.04, 0.056, 0.012, 'rgba(138, 90, 0, 0.12)', '#8a5a00', 0.005);
      say(pen, stamp, 0.17, y, STAMP, '#8a5a00', 750);
    }
    let below = top;
    if (plain.length) {
      panel(pen, 0.15, below + 0.005, w - 0.2, 0.003, 0.001, 'rgba(120, 90, 40, 0.35)');
      plain.forEach((line, i) => say(pen, line, 0.15, below + 0.05 + i * PLAIN_ROW, PLAIN, '#2b2620', 650));
      below += 0.04 + plain.length * PLAIN_ROW;
    }
    if (sees) {
      let y = below + 0.03;
      panel(pen, 0.15, y - 0.03, w - 0.2, 0.003, 0.001, 'rgba(120, 90, 40, 0.35)');
      say(pen, sees.title, 0.15, y + 0.02, 0.048, '#5b4a2a', 800);
      y += 0.075;
      for (const [name, value, optIn] of sees.rows) {
        const named = say(pen, name, 0.15, y, 0.05, optIn ? '#8a7a5a' : '#2b2620', 700, { italic: optIn });
        say(pen, value, 0.15 + named + 0.05, y, 0.05, optIn ? '#8a7a5a' : '#3d3426', 600, { italic: optIn, max: w - named - 0.3 });
        y += ROW;
      }
      say(pen, sees.foot, 0.15, y + 0.005, 0.042, '#7a6a4a', 600, { italic: true });
    } else if (!plain.length) panel(pen, 0.15, h - 0.035, Math.min(0.5, w - 0.25), 0.004, 0.002, 'rgba(120, 90, 40, 0.25)');
  });
}

