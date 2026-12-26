/**
 * The record: one big clay board on the floor, and its lines. One line per record entry of the run, in write order:
 * a plain sentence built from the entry's own values (copy.ts · plainLine), a badge naming where it came from, in its
 * source's colour, and the step that wrote it, quietly. The exact keys are in "Every line, as text" below the film. The model's words are a dashed line: they are
 * filed, never solid. Only the agent writes here: every line flies in from the agent's hand.
 */
import { Color, Group, type MeshStandardMaterial } from 'three';
import { BADGE, plainLine, stepOf } from '../copy';
import type { HowRun, RecordEntry } from '../types';
import { INK, SoftBox, ease, lerp, win } from './kit';
import { box as slab, clay, put, words } from './models';
import { FLY, SOURCE, X, landings } from './script';
import { box, drop, say, sheet, wide, type Sheet } from './sheet';

export const PAPER = '#fffdf8';
const LINE = '#f3eee4';
const GOLD = '#ffc700';
/** The board: how wide, its body from the floor up, and where its lines go. */
export const BOARD = { w: 11.8, legs: 0.75, body: 7.75, head: 0.85, z: -1.6 } as const;
const ROW = { w: 11.2, h: 0.5, gap: 0.58, top: BOARD.legs + BOARD.body - BOARD.head - 0.4 } as const;
/** The height of the middle of line i, on the floor's scale. */
export const rowY = (i: number) => ROW.top - i * ROW.gap;
/** Where the board's right edge is, and its top. */
export const EDGE = { right: X.record + BOARD.w / 2, top: BOARD.legs + BOARD.body } as const;

/** A board on two legs, with a coloured head that says what it is. Ported from the vizfootprint floor (scene.ts · board). */
export function board(room: Group, name: string, [w, h]: readonly [number, number], colour: string, ink = '#ffffff', note?: string) {
  for (const x of [-w / 2 + 0.55, w / 2 - 0.55]) slab(room, [0.26, 1.1, 0.5], clay(colour), [x, 0.5, 0], 0.1);
  slab(room, [w, h, 0.5], clay(PAPER), [0, 0.75 + h / 2, 0], 0.26);
  slab(room, [w, 0.85, 0.62], clay(colour), [0, 0.75 + h - 0.42, 0], 0.24);
  words(room, name, 0.42, [-w / 2 + 0.35, 0.75 + h - 0.42, 0.33], ink, true);
  if (note) {
    const print = words(room, note, 0.24, [0, 0.75 + h - 0.42, 0.33], ink, true);
    print.position.x = w / 2 - 0.35 - print.wide;
  }
}

/** One line, printed: the source's colour, the line in plain words, the step that wrote it, and where it came from. */
function face(entry: RecordEntry, run: HowRun): Sheet {
  const words = entry.from === 'model';
  return sheet(ROW.w, ROW.h, (pen) => {
    const mid = ROW.h / 2;
    if (words) box(pen, 0.03, 0.03, ROW.w - 0.06, ROW.h - 0.06, 'rgb(255 255 255 / 55%)', 0.14, '#7d7a90');
    else box(pen, 0.14, 0.11, 0.12, ROW.h - 0.22, SOURCE[entry.from], 0.06);
    const from = BADGE[entry.from];
    const tag = wide(pen, from, 0.19, 750) + 0.34;
    const right = ROW.w - 0.14;
    if (words) box(pen, right - tag, mid - 0.16, tag, 0.32, null, 0.16, '#7d7a90');
    else box(pen, right - tag, mid - 0.16, tag, 0.32, SOURCE[entry.from], 0.16);
    say(pen, from, right - tag / 2, mid + 0.01, 0.19, words ? '#5f5c70' : entry.from === 'framework' ? INK : '#ffffff', 750, undefined, { align: 'center', italic: words });
    const step = stepOf(entry);
    const by = wide(pen, step, 0.16, 600);
    say(pen, step, right - tag - 0.18 - by, mid + 0.01, 0.16, '#8a8799', 600);
    say(pen, plainLine(entry, run), 0.42, mid + 0.01, 0.27, words ? '#5f5c70' : INK, 700, right - tag - by - 0.42 - 0.5, { italic: words });
  }, words);
}

export interface Line {
  readonly entry: RecordEntry;
  readonly when: number;
  readonly one: Group;
  readonly paint: MeshStandardMaterial | null;
  readonly face: Sheet;
}

/** The lines of one run. `draw` puts each where it is for a point of the story. */
export class Lines extends Group {
  readonly lines: Line[];
  private readonly lit = new Set<string>();
  private readonly gold = new Color(GOLD);
  private readonly plain = new Color(LINE);

  constructor(run: HowRun, lit: readonly string[]) {
    super();
    const entries = run.entries;
    for (const id of lit) this.lit.add(id);
    const when = landings(entries);
    this.lines = entries.map((entry, i) => {
      const one = put(this, new Group(), [0, rowY(i), 0.33]);
      const paint = entry.from === 'model' ? null : clay(LINE);
      if (paint) one.add(new SoftBox(paint, 0.1).size(ROW.w, ROW.h, 0.18));
      const printed = put(one, face(entry, run), [0, 0, 0.1]);
      return { entry, when: when[i]!, one, paint, face: printed };
    });
  }

  /** The line for an entry id: its height on the board. */
  heightOf(id: string) {
    const i = this.lines.findIndex(({ entry }) => entry.id === id);
    return i < 0 ? null : rowY(i);
  }

  /** `hand` is where the agent's hand is, in the board's own space; `glow`, how lit the lines the check points at are. */
  draw(p: number, hand: { x: number; y: number; z: number }, glow: number) {
    this.lines.forEach(({ entry, when, one, paint }, i) => {
      const u = win(when, when + FLY, p);
      one.visible = u > 0;
      if (!one.visible) return;
      const go = ease.out(u);
      one.position.set(lerp(hand.x, 0, go), lerp(hand.y, rowY(i), go), lerp(hand.z, 0.33, go));
      one.scale.setScalar(lerp(0.28, 1, ease.back(u)));
      one.rotation.z = (1 - go) * 0.25;
      if (paint) paint.color.copy(this.plain).lerp(this.gold, this.lit.has(entry.id) ? glow * 0.85 : 0);
    });
  }

  dispose() {
    for (const { face: printed, one, paint } of this.lines) {
      drop(printed);
      paint?.dispose();
      one.traverse((part) => {
        if (part instanceof SoftBox) part.geometry.dispose();
      });
    }
  }
}
