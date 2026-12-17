/**
 * The boards beside the record: the standing the check gives, and a small tag. Their values all come from the run.
 */
import { REASON_PLAIN, STANDING_WORDS, plainReason, plainStanding } from '../copy';
import { FILM_WORDS } from './labels';
import type { HowRun } from '../types';
import { Card } from './card';
import { MONO, panel, say, wide, wrap } from './ink';
import { GOLD, MARK, STANDING_TINT } from './palette';

const BOARD = 'rgba(12, 15, 24, 0.9)';

/**
 * The standing the check gives: the word, its plain reasons, which of its checks could run on this record (only
 * those the run counts as run), and the code it is stored as.
 */
export function standingCard(run: HowRun): Card {
  const word = STANDING_WORDS[run.standing] ?? run.standing;
  const tint = STANDING_TINT[run.standing] ?? '#b4b4c0';
  const reasons = run.reasons.length ? run.reasons.map((r) => plainReason(r.reason, run)) : [plainStanding(run)];
  const w = 2.15;
  const lines = reasons.map((reason) => wrap(reason, 0.072, 650, w - 0.42));
  const ran = run.checks.filter((c) => c.ran > 0);
  const ranLine = ran.length
    ? `${FILM_WORDS.ran}: ${ran.map((c) => `${c.check} ${c.ran} of ${c.of}`).join(' · ')}`
    : `${FILM_WORDS.noneRan} (0 of ${run.checks.reduce((n, c) => n + c.of, 0)})`;
  const ranLines = wrap(ranLine, 0.052, 600, w - 0.3);
  /* with checking on, each field the plan named and what its check decided */
  const fields = run.plan?.fields ?? [];
  const saved = run.withheld && run.liveStanding === null;
  const h = 0.62 + lines.reduce((n, l) => n + l.length * 0.095 + 0.04, 0) + (fields.length ? 0.1 + fields.length * 0.085 : 0) + ranLines.length * 0.07 + 0.16 + (saved ? 0.08 : 0);
  return new Card(w, h, (pen) => {
    panel(pen, 0.01, 0.01, w - 0.02, h - 0.02, 0.09, BOARD, tint, 0.018);
    say(pen, FILM_WORDS.check, 0.15, 0.14, 0.064, GOLD, 750, { max: w - 0.3 });
    say(pen, word, 0.15, 0.38, 0.2, tint, 850, { max: w - 0.3 });
    let y = 0.6;
    for (const reason of lines) {
      pen.beginPath();
      pen.arc(0.2, y, 0.028, 0, Math.PI * 2);
      pen.fillStyle = GOLD;
      pen.fill();
      reason.forEach((line, k) => say(pen, line, 0.29, y + k * 0.095, 0.072, '#eef0f6', 650));
      y += reason.length * 0.095 + 0.04;
    }
    if (fields.length) {
      say(pen, FILM_WORDS.fields, 0.15, y + 0.03, 0.056, '#d8dceb', 750);
      y += 0.1;
      for (const f of fields) {
        const pass = f.decision === 'checked-pass';
        pen.beginPath();
        pen.arc(0.2, y, 0.032, 0, Math.PI * 2);
        pen.fillStyle = pass ? MARK.pass : MARK.fail;
        pen.fill();
        say(pen, pass ? '✓' : '✕', 0.2, y + 0.003, 0.046, '#0d0f14', 900, { align: 'center' });
        say(pen, `${f.key} · ${REASON_PLAIN[f.reason] ?? f.reason}`, 0.27, y, 0.062, '#eef0f6', 650, { max: w - 0.4 });
        y += 0.085;
      }
    }
    ranLines.forEach((line, k) => say(pen, line, 0.15, y + 0.02 + k * 0.07, 0.052, '#b8bfd2', 600));
    y += ranLines.length * 0.07;
    say(pen, `standing: ${run.standing}`, 0.15, y + 0.06, 0.05, '#8f96aa', 500, { face: MONO });
    if (saved) say(pen, FILM_WORDS.savedRecording, 0.15, y + 0.14, 0.05, '#8f96aa', 600, { italic: true });
  });
}

/** A small tag: "held back", "withheld". */
export function tag(text: string, tone: string, ink = '#0d0f14'): Card {
  const w = wide(text, 0.07, 800) + 0.16;
  return new Card(w, 0.14, (pen) => {
    panel(pen, 0.005, 0.005, w - 0.01, 0.13, 0.065, tone);
    say(pen, text, w / 2, 0.072, 0.07, ink, 800, { align: 'center' });
  });
}

