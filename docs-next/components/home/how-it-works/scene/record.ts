/**
 * The record: a pane of glass behind the cast. Only the framework writes on it: each line appears when its stage
 * commits, written left to right with a spark at the pen's tip. Every line keeps who it came from on its badge; the
 * model's words are dashed and dimmer. A line that holds an outcome carries its mark (marks.ts).
 */
import { AdditiveBlending, Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, type Material } from 'three';
import { Card } from './card';
import { panel, say, wide } from './ink';
import { ease, span, win } from './math';
import { GLYPH } from './marks';
import { GOLD, MARK, MODEL, VOICE, type Mark } from './palette';
import type { EntryFrom } from '../types';

/** The pane's width, and how much room the heading and each line take; it grows a line taller as each is written. */
export const GLASS = { w: 3.1, head: 0.32, row: 0.15, fewest: 3 } as const;
/** How tall the pane stands with `rows` lines written (a fraction while one is being made room for). */
const glassHeight = (rows: number) => GLASS.head + Math.max(rows, GLASS.fewest) * GLASS.row + 0.08;
/** How long one line takes to write, on the cursor. */
export const WRITE = 0.055;

export interface Row {
  readonly id: string;
  readonly from: EntryFrom;
  readonly text: string;
  readonly badge: string;
  readonly mark: Mark | null;
  /** When it is written, on the cursor. */
  readonly when: number;
}

const ROW_W = GLASS.w - 0.2;
const LEFT = -GLASS.w / 2 + 0.1;
const TEXT = 0.092;

function rowCard(row: Row): Card {
  const model = row.from === 'model';
  const tone = VOICE[row.from];
  const bw = wide(row.badge, 0.06, 800) + 0.1;
  return new Card(ROW_W, GLASS.row, (pen) => {
    if (model) panel(pen, 0.005, 0.012, ROW_W - 0.01, GLASS.row - 0.024, 0.04, 'rgba(60, 40, 120, 0.28)', MODEL, 0.008, 0.03);
    panel(pen, 0.03, 0.025, bw, 0.1, 0.05, model ? null : tone, model ? MODEL : undefined, 0.008, model ? 0.02 : undefined);
    say(pen, row.badge, 0.03 + bw / 2, 0.076, 0.06, model ? MODEL : '#101218', 800, { align: 'center' });
    const room = ROW_W - bw - 0.12 - (row.mark ? 0.16 : 0.04);
    say(pen, row.text, bw + 0.1, 0.077, TEXT, model ? '#cdbfff' : '#f6f3ec', model ? 560 : 640, { max: room, italic: model });
    if (row.mark) {
      const x = ROW_W - 0.08;
      pen.beginPath();
      pen.arc(x, 0.075, 0.048, 0, Math.PI * 2);
      pen.fillStyle = MARK[row.mark];
      pen.fill();
      say(pen, GLYPH[row.mark], x, 0.078, 0.066, '#0d0f14', 900, { align: 'center' });
    }
  }, false);
}

interface Line {
  readonly row: Row;
  readonly card: Card;
  readonly glow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly i: number;
}

export class Glass extends Group {
  private lines: Line[] = [];
  private readonly pane: MeshBasicMaterial;
  private readonly edge: MeshBasicMaterial;
  private readonly heading: Card;
  /** The pane and its four edges, sized to the run in `write`. */
  private readonly frame: Mesh[];
  /** How tall the pane stands for the run on it. */
  h = glassHeight(0);

  /** `foot`: where the middle of the pane's foot stands. */
  constructor(private readonly foot: Vector3) {
    super();
    this.pane = new MeshBasicMaterial({ color: '#0a1626', transparent: true, opacity: 0.66, depthWrite: false });
    this.edge = new MeshBasicMaterial({ color: '#bfe6ff', transparent: true });
    const t = 0.014;
    this.frame = [
      new Mesh(new PlaneGeometry(GLASS.w, 1), this.pane),
      ...[[GLASS.w + t, t], [GLASS.w + t, t], [t, 1], [t, 1]].map(([sx, sy]) => new Mesh(new BoxGeometry(sx, sy, t), this.edge)),
    ];
    this.add(...this.frame);
    this.heading = new Card(GLASS.w - 0.2, GLASS.head - 0.06, (pen) => {
      say(pen, 'The record', 0.02, 0.13, 0.13, '#ffffff', 800);
      const label = 'written by the framework';
      const lw = wide(label, 0.062, 800) + 0.14;
      const x = wide('The record', 0.13, 800) + 0.14;
      panel(pen, x, 0.07, lw, 0.12, 0.06, GOLD);
      say(pen, label, x + lw / 2, 0.132, 0.062, '#16120a', 800, { align: 'center' });
    }, false);
    this.add(this.heading);
    this.size(this.h);
  }

  /** Stands the pane `h` tall on its foot. */
  private size(h: number) {
    this.h = h;
    this.position.copy(this.foot).setY(this.foot.y + h / 2);
    const [pane, top, bottom, left, right] = this.frame as [Mesh, Mesh, Mesh, Mesh, Mesh];
    pane.scale.y = h;
    top.position.set(0, h / 2, 0);
    bottom.position.set(0, -h / 2, 0);
    left.position.set(-GLASS.w / 2, 0, 0);
    right.position.set(GLASS.w / 2, 0, 0);
    left.scale.y = right.scale.y = h;
    this.heading.position.set(0, h / 2 - GLASS.head / 2 - 0.02, 0.004);
    this.updateMatrixWorld(true);
  }

  /** The world's height of the pane's top. */
  get top() {
    return this.foot.y + this.h;
  }

  /** What the pane takes up in the world, a little proud of it in front. */
  get bounds(): Box3 {
    const { x, y, z } = this.foot;
    return new Box3(new Vector3(x - GLASS.w / 2, y - 0.1, z), new Vector3(x + GLASS.w / 2, y + this.h + 0.06, z + 0.2));
  }

  /** Puts a run's lines on the pane, unwritten. */
  write(rows: readonly Row[]) {
    this.clearLines();
    this.lines = rows.map((row, i) => {
      const card = rowCard(row);
      const glow = new Mesh(new PlaneGeometry(ROW_W + 0.06, GLASS.row), new MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }));
      this.add(glow, card);
      return { row, card, glow, i };
    });
    this.grow(0);
  }

  /** Stands the pane as tall as the lines written by `p` need, making room for each just before it is written. */
  grow(p: number) {
    const written = this.lines.reduce((n, { row }) => n + ease.inOut(win(row.when - 0.05, row.when - 0.005, p)), 0);
    this.size(glassHeight(written));
    for (const { card, glow, i } of this.lines) {
      card.position.y = glow.position.y = this.yOf(i);
      card.position.z = 0.006;
      glow.position.z = 0.003;
    }
  }

  /** The height of line `i` in the pane's own space. */
  private yOf(i: number) {
    return this.h / 2 - GLASS.head - GLASS.row * (i + 0.5);
  }

  /**
   * Draws the pane at `p`: `shown` fades the whole pane (it rises with the set, and dims when the film is back at the
   * laptop); `lit` says how much each line is lit by the check. Hands back the pen's tip while a line is being written.
   */
  draw(p: number, shown: number, lit: (id: string) => number): Vector3 | null {
    this.visible = shown > 0.01;
    this.pane.opacity = 0.66 * shown;
    this.edge.opacity = shown;
    this.heading.show(shown, false);
    let tip: Vector3 | null = null;
    for (const { row, card, glow, i } of this.lines) {
      const y = this.yOf(i);
      const k = win(row.when, row.when + WRITE, p);
      card.visible = k > 0.001 && shown > 0.01;
      card.material.opacity = shown * (row.from === 'model' ? 0.86 : 1);
      card.scale.x = Math.max(0.001, k);
      card.position.x = LEFT + (ROW_W * k) / 2;
      card.material.map!.repeat.x = Math.max(0.001, k);
      if (k > 0 && k < 1) tip = new Vector3(LEFT + ROW_W * k, y, 0.02).applyMatrix4(this.matrixWorld);
      const flash = row.mark ? span(row.when + WRITE, row.when + WRITE + 0.01, row.when + WRITE + 0.04, row.when + WRITE + 0.12, p) : 0;
      const check = lit(row.id);
      glow.material.color.set(check > flash ? GOLD : row.mark ? MARK[row.mark] : GOLD);
      glow.material.opacity = Math.max(check * 0.42, ease.out(flash) * 0.34) * shown;
      glow.visible = glow.material.opacity > 0.005;
    }
    return tip;
  }

  /** The heights of the first and the last line, in the pane's own space: what the check reads. */
  get span(): [number, number] {
    return [this.yOf(0), this.yOf(Math.max(0, this.lines.length - 1))];
  }

  private clearLines() {
    for (const { card, glow } of this.lines) {
      card.dispose();
      glow.geometry.dispose();
      (glow.material as Material).dispose();
      this.remove(card, glow);
    }
    this.lines = [];
  }

  dispose() {
    this.clearLines();
    this.heading.dispose();
    this.traverse((node) => {
      const mesh = node as Mesh;
      mesh.geometry?.dispose();
      (mesh.material as Material | undefined)?.dispose();
    });
  }
}
