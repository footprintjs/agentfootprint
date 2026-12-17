/** A small rounded badge of words beside the record: "held back", "the check reads only the glass". */
import { Card } from '../look/card';
import { panel, say, wide } from '../look/ink';

export function pill(text: string, tone: string, ink = '#0d0f14'): Card {
  const w = wide(text, 0.07, 800) + 0.16;
  return new Card(w, 0.14, (pen) => {
    panel(pen, 0.005, 0.005, w - 0.01, 0.13, 0.065, tone);
    say(pen, text, w / 2, 0.072, 0.07, ink, 800, { align: 'center' });
  });
}
