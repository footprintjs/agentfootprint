/**
 * The chat on the laptop's screen: the question being typed, sent, the wait, and what came back with its standing.
 * Every word on it is the run's: the question, what the caller got back (the answer, or why it was withheld), and the
 * standing with its plain reason.
 */
import { panel, say, wide, wrap, type Pen } from '../look/ink';

export const SCREEN = { w: 1.58, h: 0.99 } as const;

export interface Chat {
  readonly typed: string;
  readonly caret: boolean;
  readonly sent: string | null;
  readonly waiting: boolean;
  /** Lit while Enter is down. */
  readonly send: boolean;
  readonly answer: { readonly text: string; readonly withheld: boolean } | null;
  readonly badge: { readonly word: string; readonly line: string; readonly tint: string; readonly note: string } | null;
}

/** A key for the screen's state: it is drawn again only when this changes. */
export const chatKey = (c: Chat) => JSON.stringify(c);

export function drawChat(pen: Pen, c: Chat) {
  const { w, h } = SCREEN;
  pen.fillStyle = '#0e1016';
  pen.fillRect(0, 0, w, h);
  pen.fillStyle = '#151924';
  pen.fillRect(0, 0, w, 0.1);
  for (const [i, color] of ['#ff5f57', '#febc2e', '#28c840'].entries()) {
    pen.beginPath();
    pen.arc(0.05 + i * 0.035, 0.05, 0.011, 0, Math.PI * 2);
    pen.fillStyle = color;
    pen.fill();
  }
  say(pen, 'Chat', w / 2, 0.052, 0.04, '#8a90a2', 700, { align: 'center' });

  let y = 0.16;
  if (c.sent) {
    const width = wide(c.sent, 0.062) + 0.08;
    panel(pen, w - 0.06 - width, y - 0.045, width, 0.095, 0.045, '#2f62e8');
    say(pen, c.sent, w - 0.1, y + 0.003, 0.062, '#ffffff', 600, { align: 'right' });
    y += 0.13;
  }
  if (c.waiting) {
    panel(pen, 0.06, y - 0.04, 0.17, 0.085, 0.04, '#1c202b');
    for (let i = 0; i < 3; i++) {
      pen.beginPath();
      pen.arc(0.105 + i * 0.04, y + 0.003, 0.011, 0, Math.PI * 2);
      pen.fillStyle = '#8a90a2';
      pen.fill();
    }
  }
  if (c.answer) {
    const lines = wrap(c.answer.text, 0.056, 560, 1.12);
    const bw = Math.max(...lines.map((line) => wide(line, 0.056, 560))) + 0.09;
    const bh = lines.length * 0.075 + 0.05;
    panel(pen, 0.06, y - 0.045, bw, bh, 0.045, c.answer.withheld ? '#2a1a1e' : '#1c202b', c.answer.withheld ? '#d9686f' : undefined, 0.006);
    lines.forEach((line, i) => say(pen, line, 0.105, y + i * 0.075, 0.056, c.answer!.withheld ? '#ffc2c2' : '#eef0f6', 560));
    y += bh + 0.02;
  }
  if (c.badge) {
    const text = `${c.badge.word} — ${c.badge.line}`;
    const lines = wrap(text, 0.045, 650, 1.2);
    const bw = Math.max(...lines.map((line) => wide(line, 0.045, 650))) + 0.08;
    const bh = lines.length * 0.058 + 0.04 + (c.badge.note ? 0.045 : 0);
    panel(pen, 0.06, y - 0.03, bw, bh, 0.035, `${c.badge.tint}2e`, c.badge.tint, 0.005);
    lines.forEach((line, i) => say(pen, line, 0.1, y + 0.002 + i * 0.058, 0.045, c.badge!.tint, 700));
    if (c.badge.note) say(pen, c.badge.note, 0.1, y + lines.length * 0.058 - 0.004, 0.034, '#a8aec0', 600);
  }

  /* the box you type in, and its send key */
  const active = c.typed.length > 0;
  panel(pen, 0.06, h - 0.18, w - 0.12, 0.12, 0.05, '#141824', active ? '#4d7cff' : '#2c3242', 0.006);
  if (active) {
    const end = 0.1 + say(pen, c.typed, 0.1, h - 0.12, 0.06, '#f1f3f9', 560);
    if (c.caret) {
      pen.fillStyle = '#9ab6ff';
      pen.fillRect(end + 0.008, h - 0.155, 0.006, 0.07);
    }
  } else {
    say(pen, 'Ask anything', 0.1, h - 0.12, 0.055, '#5b6273', 500);
    if (c.caret) {
      pen.fillStyle = '#9ab6ff';
      pen.fillRect(0.1, h - 0.155, 0.006, 0.07);
    }
  }
  panel(pen, w - 0.17, h - 0.162, 0.085, 0.085, 0.042, c.send ? '#4d7cff' : active ? '#2f62e8' : '#232838');
  say(pen, '↵', w - 0.127, h - 0.117, 0.05, '#ffffff', 800, { align: 'center' });
}
