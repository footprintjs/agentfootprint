/**
 * The record: an upright pane of smoked glass in a walnut foot. Only one hand writes on it (its heading names whose):
 * a step's lines are staged in the air while the step runs (staged.ts) and land here, in light, when the step commits.
 * Every line keeps who it came from on its badge; quoted words (a model's) are dashed and dimmer. A line that holds an
 * outcome carries its mark; a line the check ticked gets the check's tick at its right. The pane is as tall as the
 * run's lines need, and stays that size while they land.
 */
import { AdditiveBlending, Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3, type Material } from 'three';
import { Card } from '../look/card';
import { glass, walnut } from '../look/finishes';
import { panel, say, wide, wrap } from '../look/ink';
import type { Materials } from '../look/materials';
import { ease, span, win } from '../motion/math';
import { GLYPH, GOLD, MARK, WORDS, type Mark } from '../look/palette';
import type { Placed } from '../set/place';

/** The pane's width, its heading, its foot, and the room above and below the lines. */
export const GLASS = { w: 2.6, head: 0.36, foot: 0.1, pad: 0.1 } as const;

const TEXT = 0.092;
const LINE = 0.112;
const ROW_PAD = 0.056;
/** The rows leave room at their right for the check's ticks. */
export const ROW_W = GLASS.w - 0.3;
const LEFT = -GLASS.w / 2 + 0.1;
const TICK_X = GLASS.w / 2 - 0.1;

export interface Row {
  readonly id: string;
  /** The badge's colour: who the line came from. */
  readonly tone: string;
  /** Someone's words, not evidence (a model's): dashed, violet, dimmer. */
  readonly quoted: boolean;
  readonly text: string;
  readonly badge: string;
  readonly mark: Mark | null;
  /** When it lands on the glass, on the cursor: its step's commit. */
  readonly when: number;
  /** When the check ticks it, and what its tick says. */
  readonly tick?: { readonly at: number; readonly mark: Mark };
}

/**
 * A row of the record as a card: the glass shows it, and the postman's staged line is drawn with the same face. A line
 * in the air (`air`) turns to the camera and has a dark wash behind it, so it reads over whatever is behind.
 */
export function rowCard(row: Omit<Row, 'when' | 'tick'>, air = false): Card {
  const model = row.quoted;
  const tone = row.tone;
  const bw = wide(row.badge, 0.06, 800) + 0.1;
  const room = ROW_W - bw - 0.14 - (row.mark ? 0.16 : 0.04);
  const lines = wrap(row.text, TEXT, model ? 560 : 640, room).slice(0, 2);
  const h = ROW_PAD + lines.length * LINE;
  return new Card(
    ROW_W,
    h,
    (pen) => {
      if (air) panel(pen, 0.005, 0.005, ROW_W - 0.01, h - 0.01, 0.05, model ? 'rgba(14, 10, 30, 0.8)' : 'rgba(8, 10, 18, 0.74)', model ? undefined : 'rgba(255, 214, 140, 0.55)', 0.006);
      if (model) panel(pen, 0.005, 0.01, ROW_W - 0.01, h - 0.02, 0.04, 'rgba(60, 40, 120, 0.3)', WORDS, 0.008, 0.03);
      const first = ROW_PAD / 2 + LINE / 2;
      panel(pen, 0.03, first - 0.05, bw, 0.1, 0.05, model ? null : tone, model ? WORDS : undefined, 0.008, model ? 0.02 : undefined);
      say(pen, row.badge, 0.03 + bw / 2, first + 0.001, 0.06, model ? WORDS : '#101218', 800, { align: 'center' });
      pen.shadowColor = model ? 'rgba(0,0,0,0)' : 'rgba(255, 236, 190, 0.55)';
      pen.shadowBlur = model ? 0 : 6;
      lines.forEach((line, i) => say(pen, line, bw + 0.1, first + 0.002 + i * LINE, TEXT, model ? '#cdbfff' : '#fbf8f1', model ? 560 : 640, { max: room, italic: model }));
      pen.shadowBlur = 0;
      if (row.mark) {
        const x = ROW_W - 0.08;
        pen.beginPath();
        pen.arc(x, first, 0.048, 0, Math.PI * 2);
        pen.fillStyle = MARK[row.mark];
        pen.fill();
        say(pen, GLYPH[row.mark], x, first + 0.003, 0.066, '#0d0f14', 900, { align: 'center' });
      }
    },
    air,
  );
}

/**
 * The glass itself, `w` wide, in a walnut foot `foot` high: a pane, a smoked backing that keeps the light written on it
 * readable, and polished edges that catch the light. The pane is one unit tall; `size` stretches it.
 */
function pane(kit: Materials, parent: Group, w: number, foot: number) {
  kit.part(parent, new BoxGeometry(w + 0.2, foot, 0.26), walnut(kit, '#6e4a33', 0.8, 0.2), [0, foot / 2, 0]);
  kit.part(parent, new BoxGeometry(w + 0.08, 0.012, 0.05), kit.skin('#b8935a', { metalness: 1, roughness: 0.3, envMapIntensity: 4 }), [0, foot + 0.004, 0]);
  const clear = kit.part(parent, new BoxGeometry(w, 1, 0.025), glass(kit, '#a9c2d6', 0.14));
  clear.castShadow = false;
  const smoke = new Mesh(kit.keep(new PlaneGeometry(w - 0.01, 1)), kit.keep(new MeshBasicMaterial({ color: '#050b14', transparent: true, opacity: 0.55, depthWrite: false })));
  smoke.position.z = -0.014;
  const shine = kit.keep(new MeshBasicMaterial({ color: '#cfeaff', transparent: true, opacity: 0.55, toneMapped: false }));
  const edges = [[w, 0.008, 0], [0.008, 1, -w / 2], [0.008, 1, w / 2]].map(([sx, sy, x]) => {
    const edge = new Mesh(kit.keep(new BoxGeometry(sx!, sy!, 0.027)), shine);
    edge.position.x = x!;
    return edge;
  });
  parent.add(smoke, ...edges);
  return { pane: clear, smoke, edges };
}

interface Line {
  readonly row: Row;
  readonly card: Card;
  readonly glow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly tick: Card | null;
  /** The line's middle, and its first line's middle, in the pane's own space. */
  readonly y: number;
  readonly first: number;
}

export class Glass extends Group {
  private lines: Line[] = [];
  private readonly heading: Card;
  private readonly sized: { readonly pane: Mesh; readonly smoke: Mesh; readonly edges: readonly Mesh[] };
  /** How tall the pane stands. */
  private h = 1;

  /** `at`: where it stands on the table; `title` and `by`: its heading, and who writes on it, on a gold tag. */
  constructor(kit: Materials, at: Placed, title: string, by: string) {
    super();
    this.position.set(at.x, 0, at.z);
    this.rotation.y = at.turn;
    this.sized = pane(kit, this, GLASS.w, GLASS.foot);
    this.heading = new Card(
      GLASS.w - 0.2,
      GLASS.head - 0.06,
      (pen) => {
        pen.shadowColor = 'rgba(160, 210, 255, 0.6)';
        pen.shadowBlur = 8;
        say(pen, title, 0.02, 0.15, 0.135, '#ffffff', 800);
        pen.shadowBlur = 0;
        const label = by;
        const lw = wide(label, 0.062, 800) + 0.14;
        const x = wide(title, 0.135, 800) + 0.14;
        panel(pen, x, 0.09, lw, 0.12, 0.06, GOLD);
        say(pen, label, x + lw / 2, 0.152, 0.062, '#16120a', 800, { align: 'center' });
      },
      false,
    );
    this.add(this.heading);
    this.size(1);
  }

  /** Stands the pane `h` tall in its foot. */
  private size(h: number) {
    this.h = h;
    const { pane, smoke, edges } = this.sized;
    const mid = GLASS.foot + h / 2 - 0.02;
    pane.scale.y = smoke.scale.y = h;
    pane.position.y = smoke.position.y = mid;
    const [top, left, right] = edges as [Mesh, Mesh, Mesh];
    top.position.y = mid + h / 2;
    left.scale.y = right.scale.y = h;
    left.position.y = right.position.y = mid;
    this.heading.position.set(0, this.paneTop - GLASS.head / 2 - 0.01, 0.016);
    this.updateMatrixWorld(true);
  }

  /** The pane's top, in its own space and (it stands on the table) in the world. */
  get paneTop() {
    return GLASS.foot - 0.02 + this.h;
  }
  get top() {
    return this.paneTop;
  }

  /** What the glass takes up in the world, and the room just in front of it. */
  get bounds(): Box3 {
    const box = new Box3();
    for (const x of [-GLASS.w / 2 - 0.2, GLASS.w / 2 + 0.1]) for (const y of [0, this.paneTop + 0.04]) for (const z of [-0.14, 0.3]) box.expandByPoint(this.localToWorld(new Vector3(x, y, z)));
    return box;
  }

  /** The pane's top part, where the first lines are written, near the left where their words are: a phone's close shot. */
  get head(): Box3 {
    const box = new Box3();
    for (const x of [-GLASS.w / 2 - 0.12, 0.4]) for (const y of [this.paneTop - 0.95, this.paneTop + 0.04]) for (const z of [-0.1, 0.25]) box.expandByPoint(this.localToWorld(new Vector3(x, y, z)));
    return box;
  }

  /** Puts a run's lines on the pane, not yet landed, and stands the pane as tall as they need. */
  write(rows: readonly Row[]) {
    this.clearLines();
    const cards = rows.map((row) => rowCard(row));
    const tall = cards.reduce((n, card) => n + card.h, 0);
    this.size(GLASS.head + tall + GLASS.pad);
    let y = this.paneTop - GLASS.head;
    this.lines = rows.map((row, i) => {
      const card = cards[i]!;
      const middle = y - card.h / 2;
      const glow = new Mesh(new PlaneGeometry(ROW_W + 0.06, card.h), new MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }));
      glow.position.set(LEFT + ROW_W / 2, middle, 0.016);
      card.position.set(LEFT + ROW_W / 2, middle, 0.02);
      const tick = row.tick ? tickCard(row.tick.mark) : null;
      tick?.position.set(TICK_X, y - ROW_PAD / 2 - LINE / 2, 0.024);
      this.add(glow, card, ...(tick ? [tick] : []));
      const line = { row, card, glow, tick, y: middle, first: y - ROW_PAD / 2 - LINE / 2 };
      y -= card.h;
      return line;
    });
  }

  /**
   * Draws the lines at `p`: each shows once it has landed, with a flash; `lit` says how much each is lit by the check.
   * Hands back where lines are landing now, for the sparks.
   */
  draw(p: number, lit: (id: string) => number): Vector3[] {
    const landing: Vector3[] = [];
    for (const { row, card, glow, tick, y } of this.lines) {
      const k = win(row.when - 0.012, row.when, p);
      card.visible = k > 0.001;
      card.material.opacity = k * (row.quoted ? 0.82 : 1);
      if (k > 0 && k < 1) landing.push(this.localToWorld(new Vector3(LEFT + 0.2, y, 0.03)));
      const flash = span(row.when - 0.01, row.when, row.when + 0.03, row.when + (row.mark ? 0.12 : 0.08), p);
      const check = lit(row.id);
      glow.material.color.set(check > flash ? GOLD : row.mark ? MARK[row.mark] : GOLD);
      glow.material.opacity = Math.max(check * 0.4, ease.out(flash) * 0.3);
      glow.visible = glow.material.opacity > 0.005;
      if (tick && row.tick) tick.show(win(row.tick.at, row.tick.at + 0.025, p));
    }
    return landing;
  }

  /** Where line `i` sits, in the world, and the pane's turn: where a staged line flies to. */
  slot(i: number): { readonly at: Vector3; readonly turn: Quaternion } {
    const line = this.lines[i];
    return { at: this.localToWorld(new Vector3(LEFT + ROW_W / 2, line ? line.y : this.paneTop, 0.02)), turn: this.getWorldQuaternion(new Quaternion()) };
  }

  /** Where line `i`'s tick goes, in the world: the fairy's wand touches it there. */
  tickAt(i: number): Vector3 {
    const line = this.lines[i];
    return this.localToWorld(new Vector3(TICK_X, line ? line.first : this.paneTop, 0.03));
  }

  /** Out of the glass, towards the viewer, in the world. */
  out(): Vector3 {
    return new Vector3(0, 0, 1).transformDirection(this.matrixWorld);
  }

  /** The heights of the first and the last line, in the pane's own space. */
  get span(): [number, number] {
    return [this.lines[0]?.y ?? this.paneTop, this.lines.at(-1)?.y ?? this.paneTop];
  }

  private clearLines() {
    for (const { card, glow, tick } of this.lines) {
      tick?.dispose();
      if (tick) this.remove(tick);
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
  }
}


/** The check's tick: a glowing ✓ or ✕ in a ring, at a line's left. */
function tickCard(mark: Mark): Card {
  return new Card(
    0.13,
    0.13,
    (pen) => {
      /* a ring, not a disc: the check's own tick, told apart from the outcome a line already holds */
      pen.shadowColor = MARK[mark];
      pen.shadowBlur = 10;
      pen.beginPath();
      pen.arc(0.065, 0.065, 0.048, 0, Math.PI * 2);
      pen.lineWidth = 0.012;
      pen.strokeStyle = MARK[mark];
      pen.stroke();
      say(pen, GLYPH[mark], 0.065, 0.07, 0.07, MARK[mark], 900, { align: 'center' });
      pen.shadowBlur = 0;
    },
    false,
  );
}
