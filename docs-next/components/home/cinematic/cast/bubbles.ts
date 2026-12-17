/**
 * What the cast says, as cards: the quoted words (dashed and violet), the model's thinking (a cloud that holds only what the run holds),
 * and the name plates.
 */
import { Card } from '../look/card';
import { panel, say, wide, wrap } from '../look/ink';
import { WORDS } from '../look/palette';

const SIZE = 0.12;
const PAD = 0.12;
const TAIL = 0.1;

/** The model's words: a dashed violet bubble with its tail at the bottom, never solid, because words are not evidence. */
export function speech(text: string, tag: string): Card {
  const lines = wrap(text, SIZE, 650, 2.1);
  const w = Math.max(...lines.map((line) => wide(line, SIZE, 650)), wide(tag, 0.06, 750)) + PAD * 2;
  const h = 0.13 + lines.length * 0.17 + PAD + TAIL;
  return new Card(w + 0.02, h, (pen) => {
    const body = h - TAIL;
    pen.beginPath();
    pen.roundRect(0.01, 0.01, w, body - 0.01, 0.09);
    pen.moveTo(w * 0.42, body);
    pen.lineTo(w * 0.5, h - 0.005);
    pen.lineTo(w * 0.56, body);
    pen.fillStyle = 'rgba(44, 30, 92, 0.86)';
    pen.fill();
    pen.setLineDash([0.035, 0.025]);
    pen.strokeStyle = WORDS;
    pen.lineWidth = 0.014;
    pen.stroke();
    pen.setLineDash([]);
    say(pen, tag, PAD, 0.1, 0.06, WORDS, 750);
    lines.forEach((line, i) => say(pen, line, PAD, 0.22 + i * 0.17, SIZE, '#efe9ff', 650, { italic: true }));
  });
}

/** The model's thinking: a cloud. The runs hold no thinking text, so it shows only that the model is busy. */
export function thought(text: string): Card {
  const w = Math.max(0.62, wide(text, SIZE, 700) + 0.36);
  const h = 0.56;
  return new Card(w, h, (pen) => {
    pen.fillStyle = 'rgba(44, 30, 92, 0.72)';
    pen.strokeStyle = WORDS;
    pen.lineWidth = 0.012;
    pen.setLineDash([0.03, 0.022]);
    const puffs: [number, number, number][] = [
      [w * 0.3, 0.2, 0.14],
      [w * 0.55, 0.17, 0.15],
      [w * 0.75, 0.24, 0.12],
      [w * 0.2, 0.3, 0.11],
      [w * 0.5, 0.31, 0.14],
      [w * 0.8, 0.31, 0.1],
    ];
    pen.beginPath();
    for (const [x, y, r] of puffs) {
      pen.moveTo(x + r, y);
      pen.arc(x, y, r, 0, Math.PI * 2);
    }
    pen.fill();
    pen.beginPath();
    for (const [x, y, r] of [[w * 0.42, 0.47, 0.04], [w * 0.36, 0.53, 0.022]] as const) {
      pen.moveTo(x + r, y);
      pen.arc(x, y, r, 0, Math.PI * 2);
    }
    pen.fill();
    pen.stroke();
    pen.setLineDash([]);
    say(pen, text, w / 2, 0.26, SIZE * 1.2, '#efe9ff', 800, { align: 'center' });
  });
}

/** A small plate with a name on it: who stands where. */
export function namePlate(text: string, tone: string, sub?: string): Card {
  const w = Math.max(wide(text, 0.085, 750), sub ? wide(sub, 0.055, 650) : 0) + 0.2;
  const h = sub ? 0.25 : 0.17;
  return new Card(w, h, (pen) => {
    panel(pen, 0.01, 0.01, w - 0.02, h - 0.02, 0.06, 'rgba(10, 12, 18, 0.72)', tone, 0.01);
    say(pen, text, w / 2, 0.088, 0.085, '#f5f2ea', 750, { align: 'center' });
    if (sub) say(pen, sub, w / 2, 0.18, 0.055, tone, 650, { align: 'center' });
  });
}
