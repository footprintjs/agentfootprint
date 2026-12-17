/**
 * What the cast says, as cards: your question (a solid bubble, a person's words), the model's words (dashed and
 * violet, never solid: words are not evidence), the model's thinking (a cloud that holds only what the run holds),
 * the parcel's label (the real message the framework carries) and the name plates.
 */
import { Card } from './card';
import { MONO, cut, panel, say, wide, wrap } from './ink';
import { GOLD, INK, MODEL, PAPER } from './palette';

const SIZE = 0.12;
const PAD = 0.12;
const TAIL = 0.1;

/** A speech bubble with its tail at the bottom. A person's is solid paper; the model's is dashed violet. */
export function speech(text: string, voice: 'person' | 'model', tag: string): Card {
  const lines = wrap(text, SIZE, 650, 2.1);
  const w = Math.max(...lines.map((line) => wide(line, SIZE, 650)), wide(tag, 0.06, 750)) + PAD * 2;
  const h = 0.13 + lines.length * 0.17 + PAD + TAIL;
  const person = voice === 'person';
  return new Card(w + 0.02, h, (pen) => {
    const body = h - TAIL;
    pen.beginPath();
    pen.roundRect(0.01, 0.01, w, body - 0.01, 0.09);
    pen.moveTo(w * 0.42, body);
    pen.lineTo(w * 0.5, h - 0.005);
    pen.lineTo(w * 0.56, body);
    pen.fillStyle = person ? PAPER : 'rgba(44, 30, 92, 0.82)';
    pen.fill();
    if (!person) {
      pen.setLineDash([0.035, 0.025]);
      pen.strokeStyle = MODEL;
      pen.lineWidth = 0.014;
      pen.stroke();
      pen.setLineDash([]);
    }
    say(pen, tag, PAD, 0.1, 0.06, person ? '#9d3a52' : MODEL, 750);
    lines.forEach((line, i) => say(pen, line, PAD, 0.22 + i * 0.17, SIZE, person ? INK : '#efe9ff', 650, { italic: !person }));
  });
}

/** The model's thinking: a cloud. The runs hold no thinking text, so it shows only that the model is busy. */
export function thought(text: string): Card {
  const w = Math.max(0.62, wide(text, SIZE, 700) + 0.36);
  const h = 0.56;
  return new Card(w, h, (pen) => {
    pen.fillStyle = 'rgba(44, 30, 92, 0.72)';
    pen.strokeStyle = MODEL;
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

/** The parcel's label: what kind of message it is, and the message itself, as the record holds it. */
export function parcelLabel(kind: string, message: string, tone = GOLD): Card {
  const body = cut(message, 40);
  const w = Math.max(wide(body, 0.085, 600, MONO), wide(kind, 0.065, 800)) + 0.26;
  const h = 0.36;
  return new Card(w, h, (pen) => {
    panel(pen, 0.01, 0.01, w - 0.02, h - 0.02, 0.07, 'rgba(12, 14, 22, 0.88)', tone, 0.014);
    say(pen, kind, 0.13, 0.11, 0.065, tone, 800);
    say(pen, body, 0.13, 0.245, 0.085, '#f5f2ea', 600, { face: MONO });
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
