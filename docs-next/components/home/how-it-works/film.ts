/**
 * The How it works film: one run's record filling line by line, then the check
 * reading it. Same rule as the other films on the site: a frame is a pure
 * function of a cursor. Every value drawn comes from the run it is handed,
 * which the generator recorded from a real run.
 */
import { E, Stage, clamp, fade, lerp, win } from '../stand/stage';
import { FROM_WORDS, LIMITS, STANDING_WORDS } from './copy';
import { T } from './timeline';
import type { EntryFrom, HowRun, RecordEntry, RunId } from './types';

export interface HowLabels {
  readonly run: RunId;
  readonly data: HowRun;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/* The framework's stages in the order the run passes them. */
const STRIP = ['seed', 'context', 'call-llm', 'tool-calls', 'context', 'call-llm', 'sf-route', 'Final'] as const;

/** When an entry lands in the record: its stage's moment in the story, in write order. */
function landTimes(entries: readonly RecordEntry[]): number[] {
  const seen = new Map<string, number>();
  return entries.map((entry) => {
    const group = entry.log === 'final' ? 'final' : entry.stage;
    const k = seen.get(group) ?? 0;
    seen.set(group, k + 1);
    if (group === 'seed') return T.askA + 0.4 + k * 0.4;
    if (group === 'tool-calls') return T.toolA + 0.45 + k * 0.3;
    if (group === 'sf-route') return T.planA + 0.55 + k * 0.22;
    if (group === 'final') return T.planA + 1.15 + k * 0.25;
    return T.checkA;
  });
}

function summaryOf(entry: RecordEntry): string {
  if (entry.points) return `points at ${entry.points}`;
  return entry.fields
    .filter(([k]) => k !== 'role')
    .map(([k, v]) => `${k}: ${v}`)
    .join(' · ');
}

export class HowFilm extends Stage<HowLabels> {
  private app = '#9333ea';
  private verifier = '#0d9488';

  override readPalette(el: Element) {
    super.readPalette(el);
    const cs = getComputedStyle(el);
    this.app = cs.getPropertyValue('--hw-app').trim() || this.app;
    this.verifier = cs.getPropertyValue('--hw-verifier').trim() || this.verifier;
  }

  /* This film has no word to lay out. */
  protected override onResize() {}

  private get run() {
    return this.labels.data;
  }

  private colorOf(from: EntryFrom): string {
    const th = this.th;
    switch (from) {
      case 'person':
        return th.blue;
      case 'model':
        return th.faint;
      case 'tool':
        return th.green;
      case 'tool-declaration':
        return th.amber;
      case 'app':
        return this.app;
      case 'verifier':
        return this.verifier;
      default:
        return th.yellowDeep;
    }
  }

  private standingColor(standing: string): string {
    const th = this.th;
    if (standing === 'known') return th.green;
    if (standing === 'consistent' || standing === 'ask') return th.blue;
    if (standing === 'not-sure') return th.amber;
    return th.muted;
  }

  private layout(): { strip: number; record: Rect; panel: Rect; lineH: number } {
    if (this.P) {
      return { strip: 18, record: { x: 0, y: 28, w: 360, h: 262 }, panel: { x: 0, y: 300, w: 360, h: 170 }, lineH: 29 };
    }
    return { strip: 22, record: { x: 0, y: 40, w: 440, h: 520 }, panel: { x: 462, y: 40, w: 298, h: 520 }, lineH: 35 };
  }

  /** Cut a string to fit, with an ellipsis. */
  private fit(str: string, maxW: number, font: string): string {
    const c = this.c;
    c.font = font;
    if (c.measureText(str).width <= maxW) return str;
    let lo = 0;
    let hi = str.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (c.measureText(`${str.slice(0, mid)}…`).width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return `${str.slice(0, lo)}…`;
  }

  /** A small pill. Returns its width. `align` says which end x is. */
  private tag(x: number, y: number, str: string, color: string, a: number, o: { align?: 'left' | 'right'; size?: number; solid?: boolean; dashed?: boolean } = {}) {
    if (a <= 0) return 0;
    const size = o.size ?? (this.P ? 8.5 : 9.5);
    const font = this.font(size, 700, false);
    this.c.font = font;
    const w = this.c.measureText(str).width + size * 1.3;
    const h = size * 1.75;
    const left = o.align === 'right' ? x - w : x;
    this.box(left, y - h / 2, w, h, {
      r: h / 2,
      fill: o.solid ? color : this.th.card,
      stroke: color,
      lw: 1,
      dash: o.dashed ? [3, 2.5] : undefined,
      alpha: a,
    });
    this.text(str, left + w / 2, y + 0.5, {
      size,
      weight: 700,
      color: o.solid ? this.th.bg : color,
      align: 'center',
      base: 'middle',
      alpha: a,
    });
    return w;
  }

  draw(t: number, clock: number) {
    const c = this.c;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.W, this.H);
    c.translate(this.ox, this.oy);
    c.scale(this.s, this.s);
    this.alpha = 1;
    const L = this.layout();
    const over = win(T.acctA, T.acctA + 0.3, t);
    const base = 1 - over;
    const lands = landTimes(this.run.entries);
    if (base > 0) {
      this.alpha = base;
      this.drawStrip(t, L.strip);
      const where = this.drawRecord(t, L.record, L.lineH, lands);
      this.alpha = base;
      this.drawPanel(t, L.panel, where, clock);
    }
    this.alpha = 1;
    const lim = win(T.limA - 0.05, T.limA + 0.25, t);
    const acct = win(T.acctA, T.acctA + 0.3, t) * (lim < 1 ? 1 : 0);
    if (acct > 0) this.drawAccount(t, acct);
    if (lim > 0) this.drawLimits(t, lim);
    c.globalAlpha = 1;
  }

  /* ── the stages the framework runs, with the current one lit ───────────── */
  private activeStage(t: number): number {
    if (t < T.askA) return -1;
    if (t < T.ctxA) return 0;
    if (t < T.modelA) return 1;
    if (t < T.toolA) return 2;
    if (t < T.answerA) return 3;
    if (t < T.answerA + 0.7) return 4;
    if (t < T.planA) return 5;
    if (t < T.planA + 1.3) return 6;
    if (t < T.acctA) return 7;
    return -1;
  }

  private drawStrip(t: number, h: number) {
    const th = this.th;
    const on = this.activeStage(t);
    let size = this.P ? 8.5 : 10;
    let gap = this.P ? 9 : 16;
    const font = () => this.font(size, 650, true);
    this.c.font = font();
    const pad = size * 1.2;
    let widths = STRIP.map((s) => this.c.measureText(s).width + pad * 2);
    let total = widths.reduce((a, b) => a + b, 0) + gap * (STRIP.length - 1);
    if (total > this.dw - 2) {
      const k = (this.dw - 2) / total;
      size *= k;
      gap *= k;
      widths = widths.map((w) => w * k);
      total = this.dw - 2;
    }
    let x = (this.dw - total) / 2;
    STRIP.forEach((name, i) => {
      const w = widths[i]!;
      const lit = i === on;
      const done = on >= 0 && i < on;
      this.box(x, 0, w, h, {
        r: h / 2,
        fill: lit ? th.yellow : th.card,
        stroke: lit ? th.yellowDeep : th.line,
        alpha: 1,
      });
      this.text(name, x + w / 2, h / 2 + 0.5, {
        size,
        weight: 650,
        mono: true,
        color: lit ? '#18181b' : done ? th.ink : th.faint,
        align: 'center',
        base: 'middle',
      });
      if (i < STRIP.length - 1) {
        this.text('›', x + w + gap / 2, h / 2, { size: size + 2, color: th.faint, align: 'center', base: 'middle' });
      }
      x += w + gap;
    });
  }

  /* ── the record, line by line ──────────────────────────────────────────── */
  private focusIds(t: number): Set<string> {
    const run = this.run;
    const ids = new Set<string>();
    if (t >= T.checkA + 0.7 && t < T.acctA) for (const r of run.reasons) ids.add(r.entry);
    if (t >= T.planA && t < T.checkA) {
      for (const e of run.entries) if (e.id === 'verificationPlanPin' || e.key === 'answerValidation' || e.log === 'final') ids.add(e.id);
    }
    return ids;
  }

  /** Draws the record; returns where each shown line sits, for arrows. */
  private drawRecord(t: number, R: Rect, lineH: number, lands: readonly number[]): Map<string, { y: number; h: number }> {
    const th = this.th;
    const c = this.c;
    const run = this.run;
    const where = new Map<string, { y: number; h: number }>();
    const shown = run.entries.map((entry, i) => ({ entry, p: E.out(win(lands[i]!, lands[i]! + 0.3, t)) }));
    const head = this.P ? 24 : 30;
    this.box(R.x, R.y, R.w, R.h, { r: 14, fill: th.card, stroke: th.lineStrong, alpha: 1, shadow: true });
    this.text('THE RECORD', R.x + 14, R.y + (this.P ? 8 : 11), { size: this.P ? 9 : 10.5, weight: 800, mono: true, color: th.ink, base: 'top' });
    const sub = this.P ? 'written by the framework' : 'written by the framework, read by the check';
    this.text(sub, R.x + R.w - 14, R.y + (this.P ? 8.5 : 11.5), { size: this.P ? 8.5 : 9.5, weight: 600, color: th.muted, align: 'right', base: 'top' });
    const top = R.y + head;
    const room = R.h - head - 8;
    const K = Math.floor(room / lineH);
    const count = shown.reduce((n, s) => n + s.p, 0);
    if (count <= 0) {
      this.text('empty — nothing has run yet', R.x + R.w / 2, top + room / 2, { size: this.P ? 10 : 11.5, color: th.faint, align: 'center', base: 'middle' });
      return where;
    }
    /* On a small screen the window follows the newest line, or what the check points at. */
    let start = Math.max(0, count - K);
    const focus = this.focusIds(t);
    if (focus.size && run.entries.length > K) {
      const idx = run.entries.findIndex((e) => focus.has(e.id));
      const last = run.entries.reduce((m, e, i) => (focus.has(e.id) ? i : m), -1);
      const want = clamp(Math.min(idx, last - K + 1), 0, Math.max(0, count - K));
      start = lerp(start, want, E.inOut(win(T.checkA + 0.5, T.checkA + 0.9, t) || win(T.planA, T.planA + 0.3, t)));
    }
    c.save();
    c.beginPath();
    c.rect(R.x, top - 2, R.w, room + 4);
    c.clip();
    shown.forEach(({ entry, p }, i) => {
      if (p <= 0) return;
      const y = top + (i - start) * lineH + (1 - p) * 10;
      if (y < top - lineH || y > top + room) return;
      where.set(entry.id, { y, h: lineH - 4 });
      this.drawLine(entry, R.x + 8, y, R.w - 16, lineH - 4, p, focus.has(entry.id) ? 1 : 0);
    });
    c.restore();
    if (start > 0.4) {
      this.text(`↑ ${Math.round(start)} earlier`, R.x + R.w - 14, top - 3, { size: 8.5, weight: 650, color: th.faint, align: 'right', base: 'bottom' });
    }
    /* the check reading every line */
    const scan = win(T.checkA + 0.05, T.checkA + 0.75, t);
    if (scan > 0 && scan < 1) {
      const y = top + room * scan;
      this.box(R.x + 4, y - 1, R.w - 8, 2, { r: 1, fill: th.yellow, alpha: 0.9 });
      this.glow(R.x + R.w / 2, y, R.w * 0.45, th.yellow, 0.18);
    }
    return where;
  }

  private drawLine(entry: RecordEntry, x: number, y: number, w: number, h: number, a: number, lit: number) {
    const th = this.th;
    const P = this.P;
    const color = this.colorOf(entry.from);
    const words = entry.from === 'model';
    if (lit > 0) this.box(x - 3, y - 3, w + 6, h + 6, { r: 9, fill: th.yellow, alpha: a * 0.35 * lit });
    this.box(x, y, w, h, {
      r: 7,
      fill: words ? th.bg : th.cardAlt,
      stroke: lit ? th.yellowDeep : words ? th.faint : th.line,
      lw: lit ? 1.5 : 1,
      dash: words ? [4, 3] : undefined,
      alpha: a,
    });
    if (!words) this.box(x, y + 3, 3, h - 6, { r: 1.5, fill: color, alpha: a });
    const idSize = P ? 9.5 : 11;
    const subSize = P ? 8.5 : 9.5;
    const row1 = y + (P ? 4 : 5);
    const row2 = y + (P ? 15 : 18);
    this.text(entry.id, x + 9, row1, { size: idSize, weight: 750, mono: true, color: words ? th.muted : th.ink, base: 'top', alpha: a });
    const stage = entry.log === 'final' ? `Final › ${entry.stage}` : entry.stage;
    const stageFont = this.font(P ? 8 : 9, 650, true);
    this.c.font = stageFont;
    const stageW = this.c.measureText(stage).width;
    this.text(stage, x + w - 8, row1 + 0.5, { size: P ? 8 : 9, weight: 650, mono: true, color: th.faint, align: 'right', base: 'top', alpha: a });
    this.text('by', x + w - 12 - stageW, row1 + 0.5, { size: P ? 8 : 9, weight: 500, color: th.faint, align: 'right', base: 'top', alpha: a });
    const fromWords = FROM_WORDS[entry.from];
    this.c.font = this.font(P ? 8 : 9, 750, false);
    const tagW = this.c.measureText(fromWords).width;
    this.text(fromWords, x + w - 8, row2 + 0.5, {
      size: P ? 8 : 9,
      weight: 750,
      color: words ? th.muted : color,
      align: 'right',
      base: 'top',
      alpha: a,
    });
    const font = this.font(subSize, 500, true);
    const summary = this.fit(summaryOf(entry), w - 28 - tagW, font);
    this.text(summary, x + 9, row2, { size: subSize, weight: 500, mono: true, color: th.muted, base: 'top', alpha: a });
  }

  /* ── the side panel: what happens at each step ─────────────────────────── */
  private drawPanel(t: number, R: Rect, where: Map<string, { y: number; h: number }>, clock: number) {
    const steps: [number, number, (a: number, u: number) => void][] = [
      [T.askA, T.ctxA, (a, u) => this.panelAsk(R, a, u, where)],
      [T.ctxA, T.modelA, (a, u) => this.panelContext(R, a, u, 0)],
      [T.modelA, T.toolA, (a, u) => this.panelModel(R, a, u, clock)],
      [T.toolA, T.answerA, (a, u) => this.panelTool(R, a, u)],
      [T.answerA, T.planA, (a, u) => this.panelAnswer(R, a, u)],
      [T.planA, T.checkA, (a, u) => this.panelPlan(R, a, u, t)],
      [T.checkA, T.acctA + 0.4, (a, u) => this.panelCheck(R, a, u, where)],
    ];
    for (const [a0, a1, fn] of steps) {
      const a = fade(a0, a1, t, 0.22);
      if (a > 0) fn(a, clamp((t - a0) / (a1 - a0)));
    }
  }

  private card(R: Rect, title: string, a: number, h?: number) {
    this.box(R.x, R.y, R.w, h ?? R.h, { r: 14, fill: this.th.card, stroke: this.th.lineStrong, alpha: a, shadow: true });
    this.text(title, R.x + 14, R.y + (this.P ? 10 : 13), {
      size: this.P ? 8.5 : 9.5,
      weight: 800,
      mono: true,
      color: this.th.muted,
      base: 'top',
      alpha: a,
    });
  }

  private panelAsk(R: Rect, a: number, u: number, where: Map<string, { y: number; h: number }>) {
    const th = this.th;
    const q = this.run.entries.find((e) => e.id === 'history[0]')?.fields.find(([k]) => k === 'content')?.[1] ?? '';
    const P = this.P;
    const px = R.x + (P ? 40 : 60);
    const py = R.y + (P ? 70 : 150);
    this.person(px, py, P ? 22 : 30, a, 'you');
    const bx = px + (P ? 36 : 46);
    const bw = P ? 200 : 190;
    const bh = P ? 40 : 48;
    const pop = E.back(win(0, 0.18, u));
    this.box(bx, py - bh / 2 - 10, bw * pop, bh, { r: 12, fill: th.card, stroke: th.blue, lw: 1.5, alpha: a });
    if (pop > 0.9) this.text(`“${q}”`, bx + 14, py - 10, { size: P ? 13 : 15, weight: 700, base: 'middle', alpha: a });
    /* into the record */
    const line = where.get('history[0]');
    if (line && !P) {
      const from: [number, number] = [bx, py + 20];
      const to: [number, number] = [R.x - 30, line.y + line.h / 2];
      const pts = this.pts(from, [from[0] - 40, from[1] + 30], [to[0] + 60, to[1]], to);
      this.stroke(pts, 0, E.out(win(0.15, 0.45, u)), { color: th.blue, lw: 1.5, alpha: a * 0.7, dash: [4, 4] });
    }
    const note = P ? 'seed writes it as history[0]' : 'The seed stage writes it as history[0].';
    this.text(note, R.x + (P ? 12 : 24), py + (P ? 58 : 80), { size: P ? 10 : 11.5, weight: 600, color: th.muted, alpha: a * win(0.2, 0.4, u) });
  }

  private panelContext(R: Rect, a: number, u: number, callIndex: number) {
    const th = this.th;
    const P = this.P;
    const call = this.run.calls[callIndex];
    if (!call) return;
    this.card(R, `WHAT THE MODEL SEES · CALL ${call.iteration}`, a);
    const msgs = call.messages.map((m) => (m.text ? `${m.source} “${m.text}”` : m.source)).join(', ');
    const rows: [string, string, boolean][] = [
      ['Instructions', call.instructionsChars ? `${call.instructionsChars} characters` : 'none set by this app', false],
      ['Messages', `${call.messages.length} · ${msgs}`, false],
      ['Tools', `${call.tools.join(', ')} · every tool, by default`, false],
      ['Rules that fire this turn', `opt-in · ${call.activated} here`, true],
      ['A skill’s instructions', 'opt-in · after the model opens it', true],
      ['Fewer tools per call', 'opt-in', true],
    ];
    const top = R.y + (P ? 28 : 40);
    const rh = P ? 22 : 54;
    rows.forEach(([k, v, opt], i) => {
      const ra = a * win(0.05 + i * 0.07, 0.15 + i * 0.07, u);
      if (ra <= 0) return;
      const y = top + i * rh;
      const x = R.x + 12;
      const w = R.w - 24;
      this.box(x, y, w, rh - (P ? 3 : 8), { r: 8, fill: opt ? th.bg : th.cardAlt, stroke: opt ? th.faint : th.line, dash: opt ? [4, 3] : undefined, alpha: ra });
      if (P) {
        this.text(k, x + 8, y + (rh - 3) / 2, { size: 9, weight: 750, color: opt ? th.muted : th.ink, base: 'middle', alpha: ra });
        const vf = this.font(8.5, 550, true);
        this.text(this.fit(v, w * 0.56, vf), x + w - 8, y + (rh - 3) / 2, { size: 8.5, weight: 550, mono: true, color: th.muted, align: 'right', base: 'middle', alpha: ra });
      } else {
        this.text(k, x + 10, y + 8, { size: 11, weight: 750, color: opt ? th.muted : th.ink, base: 'top', alpha: ra });
        this.text(this.fit(v, w - 20, this.font(9.5, 550, true)), x + 10, y + 26, { size: 9.5, weight: 550, mono: true, color: th.muted, base: 'top', alpha: ra });
      }
    });
    const foot = 'Dashed: only when your app sets it up.';
    this.text(foot, R.x + 14, top + rows.length * rh + (P ? 2 : 6), { size: P ? 8.5 : 10, weight: 600, color: th.faint, base: 'top', alpha: a * win(0.5, 0.6, u) });
  }

  private panelModel(R: Rect, a: number, u: number, clock: number) {
    const th = this.th;
    const P = this.P;
    const request = this.run.entries.find((e) => e.from === 'model')?.fields.find(([k]) => k === 'toolCalls')?.[1] ?? '';
    const cx = R.x + R.w / 2;
    const my = R.y + (P ? 40 : 110);
    const bob = Math.sin(clock * 1.4) * 2;
    this.box(cx - 54, my - 24 + bob, 108, 48, { r: 12, fill: th.ink, alpha: a });
    this.text('model', cx, my + bob, { size: 14, weight: 800, color: th.bg, align: 'center', base: 'middle', alpha: a });
    const pop = E.back(win(0.12, 0.32, u));
    const bw = Math.min(R.w - 24, P ? 300 : 270);
    const by = my + (P ? 34 : 56);
    const bh = P ? 44 : 64;
    if (pop > 0) {
      this.box(cx - (bw / 2) * pop, by, bw * pop, bh, { r: 12, fill: th.bg, stroke: th.faint, lw: 1.5, dash: [5, 4], alpha: a });
      if (pop > 0.9) {
        this.text(this.fit(request, bw - 24, this.font(P ? 11 : 12.5, 650, true)), cx, by + (P ? 15 : 22), { size: P ? 11 : 12.5, weight: 650, mono: true, color: th.muted, align: 'center', base: 'middle', alpha: a });
        this.text('the model’s words · not proof', cx, by + (P ? 32 : 46), { size: P ? 9 : 10.5, weight: 700, color: th.faint, align: 'center', base: 'middle', alpha: a });
      }
    }
    if (!P) {
      this.para('It is filed in history once the tool-calls stage commits, beside what the tool did.', R.x + 18, by + bh + 26, R.w - 36, { size: 11.5, weight: 550, color: th.muted, alpha: a * win(0.4, 0.55, u) });
    }
  }

  private panelTool(R: Rect, a: number, u: number) {
    const th = this.th;
    const P = this.P;
    const run = this.run;
    const cx = R.x + R.w / 2;
    const ty = R.y + (P ? 30 : 100);
    this.box(cx - 60, ty - 22, 120, 44, { r: 12, fill: th.cardAlt, stroke: th.green, lw: 1.5, alpha: a });
    this.text('weather', cx, ty, { size: 14, weight: 800, mono: true, color: th.ink, align: 'center', base: 'middle', alpha: a });
    const kind = run.tool.kind;
    const color = kind === 'threw' ? th.red : kind === 'absent' ? th.amber : th.green;
    const head = kind === 'threw' ? 'THREW' : kind === 'absent' ? 'RETURNED: NOTHING FOUND' : 'RETURNED';
    const ra = a * win(0.08, 0.2, u);
    const ry = ty + (P ? 30 : 46);
    const rh = P ? 52 : 74;
    this.box(R.x + 12, ry, R.w - 24, rh, { r: 10, fill: th.card, stroke: color, lw: 1.5, alpha: ra });
    this.text(head, R.x + 24, ry + (P ? 8 : 11), { size: P ? 8.5 : 9.5, weight: 800, mono: true, color, base: 'top', alpha: ra });
    let detail = run.tool.text;
    if (kind === 'absent') {
      const cov = run.entries.find((e) => e.key === 'coverageDeclared')?.fields ?? [];
      const get = (k: string) => cov.find(([f]) => f === k)?.[1] ?? '';
      detail = `checked ${get('checked')} · did not check ${get('notChecked')}`;
    }
    this.para(detail, R.x + 24, ry + (P ? 22 : 30), R.w - 48, { size: P ? 10 : 12, weight: 650, mono: true, alpha: ra });
    if (!P) {
      const note =
        kind === 'threw'
          ? 'The run does not stop. The error becomes the tool’s result.'
          : kind === 'absent'
            ? 'The tool also declared what it checked and what it did not.'
            : 'The framework writes that it started and how it ended.';
      this.para(note, R.x + 18, ry + rh + 20, R.w - 36, { size: 11.5, weight: 550, color: th.muted, alpha: a * win(0.3, 0.45, u) });
    }
  }

  private panelAnswer(R: Rect, a: number, u: number) {
    const th = this.th;
    const P = this.P;
    const run = this.run;
    const call = run.calls[1];
    if (call) {
      const line = `call ${call.iteration} · rebuilt · ${call.messages.length} messages · tools: ${call.tools.join(', ')}`;
      this.text(this.fit(line, R.w - 24, this.font(P ? 9 : 10, 650, true)), R.x + 12, R.y + (P ? 6 : 16), { size: P ? 9 : 10, weight: 650, mono: true, color: th.faint, base: 'top', alpha: a * win(0, 0.15, u) });
    }
    const pa = a * win(0.2, 0.35, u);
    const w = R.w - 24;
    const h = P ? 70 : 104;
    const y = R.y + (P ? 24 : 46) + h / 2;
    this.plate(R.x + 12 + w / 2, y, w, h, {
      label: 'THE ANSWER · THE MODEL’S WORDS',
      text: run.answer.text,
      mono: run.plan !== undefined,
      dashed: true,
      tint: th.faint,
      size: P ? 12.5 : 15,
      alpha: pa,
    });
    const notes = [
      run.answer.heldBack ? 'Held back from the stream until the checks finish.' : 'Delivered as the model wrote it.',
      'Checked against the record. Never counted as evidence.',
    ];
    if (!P) {
      notes.forEach((n, i) => this.para(n, R.x + 18, y + h / 2 + 22 + i * 40, R.w - 36, { size: 11.5, weight: 600, color: th.muted, alpha: a * win(0.4 + i * 0.1, 0.5 + i * 0.1, u) }));
    } else {
      this.text(notes[0]!, R.x + 12, y + h / 2 + 14, { size: 9.5, weight: 600, color: th.muted, alpha: a * win(0.4, 0.5, u) });
      this.text(notes[1]!, R.x + 12, y + h / 2 + 30, { size: 9.5, weight: 600, color: th.muted, alpha: a * win(0.5, 0.6, u) });
    }
  }

  private panelPlan(R: Rect, a: number, u: number, t: number) {
    const th = this.th;
    const P = this.P;
    const plan = this.run.plan;
    if (!plan) {
      this.box(R.x + 12, R.y + (P ? 10 : 60), R.w - 24, P ? 120 : 170, { r: 12, fill: th.bg, stroke: th.faint, dash: [5, 4], lw: 1.5, alpha: a });
      this.text('NO PLAN IN THIS RUN', R.x + 28, R.y + (P ? 26 : 82), { size: P ? 9 : 10, weight: 800, mono: true, color: th.muted, base: 'top', alpha: a });
      this.para('This app named no fields to check, so nothing compares the answer’s values.', R.x + 28, R.y + (P ? 46 : 108), R.w - 56, { size: P ? 11 : 13, weight: 650, alpha: a });
      this.para('Runs d and e name city and tempF.', R.x + 28, R.y + (P ? 90 : 170), R.w - 56, { size: P ? 10 : 11.5, weight: 600, color: th.muted, alpha: a * win(0.3, 0.45, u) });
      return;
    }
    this.card(R, 'YOUR APP’S PLAN · FIXED BEFORE THE ANSWER', a, P ? R.h : 380);
    const rows = this.run.entries.filter((e) => e.key === 'answerValidation' && e.id !== 'answerValidation');
    const lands = landTimes(this.run.entries);
    const landOf = (id: string) => lands[this.run.entries.findIndex((e) => e.id === id)] ?? T.checkA;
    const top = R.y + (P ? 28 : 44);
    const rh = P ? 34 : 64;
    const items = [
      ...plan.fields.map((f) => ({
        name: f.key,
        what: `${f.kind} → ${f.algorithm}`,
        who: 'field algorithm',
        color: this.verifier,
        decision: f.decision,
        reason: f.reason,
        id: rows.find((r) => r.fields.some(([k, v]) => k === 'id' && v === `${f.key}:${f.algorithm}`))?.id ?? '',
      })),
      {
        name: 'your check',
        what: plan.appCheck.split(':').slice(0, -1).join(':'),
        who: 'your app',
        color: this.app,
        decision: plan.appCheck.split(': ').pop() ?? '',
        reason: '',
        id: rows.find((r) => r.from === 'app')?.id ?? '',
      },
    ];
    items.forEach((item, i) => {
      const ra = a * win(0.05 + i * 0.08, 0.15 + i * 0.08, u);
      if (ra <= 0) return;
      const y = top + i * rh;
      const x = R.x + 12;
      const w = R.w - 24;
      this.box(x, y, w, rh - 6, { r: 8, fill: th.cardAlt, stroke: th.line, alpha: ra });
      this.box(x, y + 3, 3, rh - 12, { r: 1.5, fill: item.color, alpha: ra });
      this.text(item.name, x + 10, y + (P ? 5 : 8), { size: P ? 10 : 12, weight: 800, mono: true, base: 'top', alpha: ra });
      this.text(this.fit(item.what, P ? w * 0.5 : w - 20, this.font(P ? 8.5 : 9.5, 600, true)), P ? x + 10 : x + 10, y + (P ? 18 : 27), { size: P ? 8.5 : 9.5, weight: 600, mono: true, color: th.muted, base: 'top', alpha: ra });
      const decided = win(landOf(item.id), landOf(item.id) + 0.25, t);
      if (decided > 0) {
        const pass = item.decision === 'checked-pass';
        const label = `${pass ? 'pass' : 'fail'}${item.reason ? ` · ${item.reason}` : ''}`;
        this.tag(x + w - 8, y + (P ? 11 : 15), label, pass ? th.green : th.red, ra * decided, { align: 'right', solid: true, size: P ? 8 : 9 });
      }
      if (!P) this.text(item.who, x + 10, y + 44, { size: 9, weight: 700, color: item.color, base: 'top', alpha: ra });
    });
    const foot = top + items.length * rh + (P ? 0 : 6);
    const fa = a * win(0.35, 0.5, u);
    this.text(`mode: ${plan.mode} · from your app’s own policy`, R.x + 14, foot, { size: P ? 8.5 : 10, weight: 700, mono: true, color: th.ink, base: 'top', alpha: fa });
    if (!P) {
      this.para('The plan’s digest was written by seed before the model ran. Each decision is its own Final step.', R.x + 14, foot + 22, R.w - 28, { size: 10.5, weight: 550, color: th.muted, alpha: fa });
    }
  }

  private panelCheck(R: Rect, a: number, u: number, where: Map<string, { y: number; h: number }>) {
    const th = this.th;
    const P = this.P;
    const run = this.run;
    const show = a * win(0.2, 0.3, u);
    this.card(R, 'THE CHECK · READS THE RECORD ONLY', a, P ? R.h : 420);
    const color = this.standingColor(run.standing);
    const word = (STANDING_WORDS[run.standing] ?? run.standing).toUpperCase();
    const by = R.y + (P ? 28 : 44);
    const bh = P ? 40 : 66;
    this.box(R.x + 12, by, R.w - 24, bh, { r: 12, fill: color, alpha: show * 0.16 });
    this.box(R.x + 12, by, R.w - 24, bh, { r: 12, stroke: color, lw: 2, alpha: show });
    this.text(word, R.x + 26, by + bh / 2 - (P ? 0 : 8), { size: P ? 18 : 26, weight: 900, color, base: 'middle', alpha: show });
    this.text(`standing: ${run.standing}`, P ? R.x + R.w - 24 : R.x + 26, P ? by + bh / 2 : by + bh / 2 + 18, { size: P ? 9 : 10, weight: 650, mono: true, color: th.muted, align: P ? 'right' : 'left', base: 'middle', alpha: show });
    let y = by + bh + (P ? 8 : 14);
    const lines: { text: string; entry?: string }[] = [];
    if (run.withheld) lines.push({ text: 'answer withheld from the caller' });
    for (const r of run.reasons) lines.push({ text: `${r.reason} → ${r.entry}`, entry: r.entry });
    if (run.support) lines.push({ text: `rests on: ${run.support}` });
    if (run.standing === 'not-assessed') {
      const ran = run.checks.reduce((n, c) => n + c.ran, 0);
      const of = run.checks.reduce((n, c) => n + c.of, 0);
      lines.push({ text: `${ran} of ${of} checks could run` });
    }
    const la = a * win(0.3, 0.4, u);
    lines.forEach((line, i) => {
      const ly = y + i * (P ? 17 : 24);
      this.text(this.fit(line.text, R.w - 36, this.font(P ? 9.5 : 11, 700, true)), R.x + 20, ly, { size: P ? 9.5 : 11, weight: 700, mono: true, color: line.entry ? th.ink : th.muted, base: 'top', alpha: la });
      const at = line.entry ? where.get(line.entry) : undefined;
      if (at && !P) {
        const from: [number, number] = [R.x + 14, ly + 7];
        const to: [number, number] = [R.x - 26, at.y + at.h / 2];
        const pts = this.pts(from, [from[0] - 30, from[1]], [to[0] + 30, to[1]], to);
        this.stroke(pts, 0, E.out(win(0.35, 0.5, u)), { color: th.yellowDeep, lw: 2, alpha: la });
        this.dot(to[0], to[1], 3.5, th.yellowDeep, la * win(0.48, 0.52, u));
      }
    });
    y += lines.length * (P ? 17 : 24) + (P ? 4 : 12);
    const fa = a * win(0.45, 0.55, u);
    if (!P) {
      const checks = run.checks.map((c) => `${c.check} ${c.ran}/${c.of}`).join(' · ');
      this.para(`checks that ran: ${checks}`, R.x + 20, y, R.w - 40, { size: 9.5, weight: 600, mono: true, color: th.faint, alpha: fa });
      y += 44;
    }
    const later = run.withheld ? 'saved recording, read later → the same standing' : 'saved recording, read later → same standing';
    this.tag(R.x + 20, y + 8, later, th.muted, fa, { size: P ? 8.5 : 9.5 });
  }

  /* ── Explain this answer: the account, with a voucher on every line ────── */
  private drawAccount(t: number, a: number) {
    const th = this.th;
    const P = this.P;
    const R = { x: 0, y: P ? 0 : 10, w: this.dw, h: P ? this.dh : this.dh - 20 };
    const u = clamp((t - T.acctA) / (T.limA - T.acctA));
    this.box(R.x, R.y, R.w, R.h, { r: 16, fill: th.card, stroke: th.lineStrong, alpha: a, shadow: true });
    this.text('EXPLAIN THIS ANSWER', R.x + 16, R.y + 14, { size: P ? 9 : 10.5, weight: 800, mono: true, color: th.ink, base: 'top', alpha: a });
    this.text('accountForAnswer(recording)', R.x + R.w - 16, R.y + 14.5, { size: P ? 8.5 : 9.5, weight: 600, mono: true, color: th.muted, align: 'right', base: 'top', alpha: a });
    const rows = this.run.account;
    const top = R.y + (P ? 38 : 44);
    const rh = (R.h - (top - R.y) - 10) / rows.length;
    rows.forEach((row, i) => {
      const ra = a * win(0.04 + i * 0.06, 0.12 + i * 0.06, u);
      if (ra <= 0) return;
      const y = top + i * rh;
      const first = row.lines[0];
      /* A heading line and its bullets read as one sentence here; the full rows are on the page as text. */
      let n = 1;
      const items: string[] = [];
      while (row.lines[n]?.item) items.push(row.lines[n++]!.text);
      const rest = row.lines.length - n;
      const whole = first ? `${first.text}${items.length ? ` ${items.join(' ')}` : ''}` : '';
      this.box(R.x + 10, y + rh - 1, R.w - 20, 1, { r: 0, fill: th.line, alpha: ra });
      const voucher = first?.source ?? '';
      const vColor = voucher === 'person' ? th.blue : voucher.startsWith('tool:') ? th.green : voucher === 'app' ? this.app : th.yellowInk;
      if (P) {
        this.text(row.heading, R.x + 16, y + 6, { size: 10.5, weight: 800, base: 'top', alpha: ra });
        const vw = this.tag(R.x + R.w - 16, y + 12, voucher, vColor, ra, { align: 'right', size: 8 });
        const text = `${whole}${rest > 0 ? `  (+${rest})` : ''}`;
        this.text(this.fit(text, R.w - 40, this.font(9.5, 550, false)), R.x + 16, y + 26, { size: 9.5, weight: 550, color: first?.status === 'recorded' ? th.ink : th.muted, base: 'top', alpha: ra });
        void vw;
      } else {
        this.text(row.heading, R.x + 18, y + rh / 2, { size: 13, weight: 800, base: 'middle', alpha: ra });
        const vw = this.tag(R.x + R.w - 18, y + rh / 2, voucher, vColor, ra, { align: 'right', size: 9.5 });
        const text = `${whole}${rest > 0 ? `  (+${rest} more)` : ''}`;
        this.text(this.fit(text, R.w - 180 - vw - 30, this.font(11.5, 550, false)), R.x + 170, y + rh / 2, { size: 11.5, weight: 550, color: first?.status === 'recorded' ? th.ink : th.muted, base: 'middle', alpha: ra });
      }
    });
  }

  /* ── what it cannot do ─────────────────────────────────────────────────── */
  private drawLimits(t: number, a: number) {
    const th = this.th;
    const P = this.P;
    const u = clamp((t - T.limA) / (T.end - T.limA));
    const R = { x: 0, y: P ? 0 : 10, w: this.dw, h: P ? this.dh : this.dh - 20 };
    this.box(R.x, R.y, R.w, R.h, { r: 16, fill: th.card, stroke: th.lineStrong, alpha: a, shadow: true });
    this.text('WHAT IT CANNOT DO', R.x + 16, R.y + 14, { size: P ? 9 : 10.5, weight: 800, mono: true, color: th.ink, base: 'top', alpha: a });
    const top = R.y + (P ? 42 : 56);
    const rh = (R.h - (top - R.y) - 14) / LIMITS.length;
    LIMITS.forEach((limit, i) => {
      const ra = a * win(0.05 + i * 0.1, 0.18 + i * 0.1, u);
      if (ra <= 0) return;
      const y = top + i * rh;
      this.box(R.x + 14, y, R.w - 28, rh - 12, { r: 12, fill: th.cardAlt, stroke: th.line, alpha: ra });
      this.box(R.x + 14, y + 8, 4, rh - 28, { r: 2, fill: th.amber, alpha: ra });
      this.para(limit, R.x + 34, y + (P ? 16 : 24), R.w - 70, { size: P ? 13 : 19, weight: 700, alpha: ra, lh: P ? 17 : 24 });
    });
  }
}
