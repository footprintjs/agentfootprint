/**
 * The boards beside the record: what the model sees on a call (not evidence, so never on the record), your app's
 * plan with each decision's stamp, and the standing the check gives. Their values all come from the run.
 */
import { MODE_WORDS, STANDING_WORDS, plainReason, plainStanding } from '../copy';
import { FILM_WORDS, packetRows, planItems } from './labels';
import type { HowRun, ModelCall } from '../types';
import { Card } from './card';
import { MONO, panel, say, wide, wrap } from './ink';
import { GOLD, MARK, STANDING_TINT } from './palette';

const BOARD = 'rgba(12, 15, 24, 0.9)';

/** What the model sees on one call: four rows, the last one opt-in (dashed). */
export function packet(call: ModelCall): Card {
  const rows = packetRows(call);
  const [w, title] = [2.05, FILM_WORDS.sees(call.iteration)];
  const h = 0.3 + rows.length * 0.155 + 0.16;
  return new Card(w, h, (pen) => {
    panel(pen, 0.01, 0.01, w - 0.02, h - 0.02, 0.08, BOARD, '#8fb4ff', 0.012);
    say(pen, title, 0.12, 0.15, 0.088, '#dbe6ff', 800, { max: w - 0.24 });
    rows.forEach(([name, value, optIn], i) => {
      const y = 0.3 + i * 0.155;
      panel(pen, 0.09, y, w - 0.18, 0.13, 0.05, optIn ? null : 'rgba(143, 180, 255, 0.1)', optIn ? '#8a93ad' : undefined, 0.008, optIn ? 0.03 : undefined);
      const named = say(pen, name, 0.15, y + 0.066, 0.068, optIn ? '#a2aac0' : '#f2f4fa', 750);
      say(pen, value, w - 0.15, y + 0.066, 0.064, '#c6cde0', 600, { align: 'right', max: w - 0.42 - named, face: name === 'Tools offered' ? undefined : MONO });
    });
    say(pen, FILM_WORDS.notEvidence, 0.12, h - 0.1, 0.056, '#9aa3bb', 600, { italic: true, max: w - 0.24 });
  });
}

export interface PlanBoard {
  readonly board: Card;
  /** Each decision's stamp, and the line of the record it comes with. */
  readonly stamps: readonly { readonly card: Card; readonly line: string }[];
}

/** Your app's plan: one row per field and one for its own check; or, with no plan, a dashed board that says so. */
export function planBoard(run: HowRun): PlanBoard {
  const items = planItems(run);
  const w = 2.2;
  if (!run.plan) {
    const board = new Card(w, 0.62, (pen) => {
      panel(pen, 0.01, 0.01, w - 0.02, 0.6, 0.08, BOARD, '#8a93ad', 0.012, 0.05);
      say(pen, FILM_WORDS.noPlan, 0.14, 0.2, 0.1, '#e6e9f2', 800);
      say(pen, FILM_WORDS.noPlanWhy, 0.14, 0.42, 0.072, '#a8afc2', 600, { max: w - 0.28 });
    });
    return { board, stamps: [] };
  }
  const mode = MODE_WORDS[run.plan.mode] ?? run.plan.mode;
  const h = 0.4 + items.length * 0.36 + 0.06;
  const board = new Card(w, h, (pen) => {
    panel(pen, 0.01, 0.01, w - 0.02, h - 0.02, 0.08, BOARD, '#a58bff', 0.012);
    say(pen, FILM_WORDS.plan, 0.14, 0.15, 0.1, '#efeaff', 800);
    say(pen, mode, 0.14, 0.29, 0.062, '#b9a8ff', 650, { max: w - 0.28 });
    items.forEach((item, i) => {
      const y = 0.4 + i * 0.36;
      panel(pen, 0.1, y, w - 0.2, 0.31, 0.06, 'rgba(165, 139, 255, 0.1)');
      say(pen, item.name, 0.18, y + 0.09, 0.08, '#ffffff', 800, { max: 1.0 });
      say(pen, item.what, 0.18, y + 0.2, 0.056, '#c9bfff', 600, { max: 1.0 });
      say(pen, item.code, 0.18, y + 0.27, 0.046, '#9a93b8', 500, { face: MONO, max: 1.0 });
    });
  });
  const stamps = items.map((item, i) => {
    const text = `${item.pass ? 'passed' : 'failed'}${item.reason ? ` · ${item.reason}` : ''}`;
    const lines = wrap(text, 0.062, 800, 0.78);
    const sw = Math.max(...lines.map((line) => wide(line, 0.062, 800))) + 0.12;
    const sh = 0.06 + lines.length * 0.08;
    const card = new Card(sw, sh, (pen) => {
      panel(pen, 0.005, 0.005, sw - 0.01, sh - 0.01, 0.04, item.pass ? MARK.pass : MARK.fail);
      lines.forEach((line, k) => say(pen, line, sw / 2, 0.07 + k * 0.08, 0.062, '#0d0f14', 800, { align: 'center' }));
    });
    /* where the stamp sits on the board: at its row's right end, in the board's own units */
    card.userData.at = [w / 2 - 0.12 - sw / 2, h / 2 - (0.4 + i * 0.36 + 0.155)];
    return { card, line: item.line };
  });
  return { board, stamps };
}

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
  const saved = run.withheld && run.liveStanding === null;
  const h = 0.62 + lines.reduce((n, l) => n + l.length * 0.095 + 0.04, 0) + ranLines.length * 0.07 + 0.16 + (saved ? 0.08 : 0);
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

