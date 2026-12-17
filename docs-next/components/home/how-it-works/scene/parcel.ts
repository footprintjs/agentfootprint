/**
 * How the framework carries a message: a small parcel in kraft paper and twine, with a luggage tag that shows the
 * message itself as the run holds it (your question, the tool call, the tool's answer, the model's answer), cut short
 * with "…" when it is long. A parcel for the model also lists, under the message, what the model sees on that call.
 * The tag turns to the camera so it can be read.
 */
import { BoxGeometry, Group, Mesh, TorusGeometry, type Material, type Vector3 } from 'three';
import { Card } from './card';
import { MONO, cut, panel, say, wide } from './ink';
import type { Kit } from './kit';
import { hash } from './math';
import { drawn, paperGrain } from './paper';

const [W, H, D] = [0.2, 0.13, 0.16];
const PER_LINE = 30;
const TEXT = 0.068;

/** The message in at most two lines of `PER_LINE` characters: by words where it has them, else cut where it must. */
function linesOf(message: string): string[] {
  const words = message.replace(/\s+/g, ' ').trim();
  const lines: string[] = [];
  let rest = words;
  while (rest && lines.length < 2) {
    if (rest.length <= PER_LINE) {
      lines.push(rest);
      rest = '';
      break;
    }
    const space = rest.lastIndexOf(' ', PER_LINE);
    const at = space > PER_LINE / 2 ? space : PER_LINE;
    lines.push(rest.slice(0, at).trimEnd());
    rest = rest.slice(at).trimStart();
  }
  if (rest) lines[1] = cut(`${lines[1] ?? ''}${lines[1] ? ' ' : ''}${rest}`, PER_LINE);
  return lines;
}

/** What is on a tag: the kind of message, the message, and what else the model sees with it (name, value, opt-in). */
export interface Label {
  readonly kind: string;
  readonly message: string;
  readonly ink: string;
  readonly sees?: { readonly title: string; readonly rows: readonly (readonly [string, string, boolean])[]; readonly foot: string };
}

const ROW = 0.072;

/** The tag: a manila card with a reinforced hole, the kind of message, the message typed, and what the model sees. */
function tagCard({ kind, message, ink, sees }: Label): Card {
  const lines = linesOf(message);
  const rowsW = sees ? Math.max(wide(sees.title, 0.048, 800), wide(sees.foot, 0.042, 600), ...sees.rows.map(([n, v]) => wide(`${n}  ${v}`, 0.05, 650))) : 0;
  const w = Math.max(...lines.map((line) => wide(line, TEXT, 600, MONO)), wide(kind, 0.05, 800), rowsW) + 0.3;
  const extra = sees ? 0.1 + sees.rows.length * ROW + 0.07 : 0;
  const h = 0.14 + lines.length * 0.095 + extra;
  return new Card(w, h, (pen) => {
    pen.beginPath();
    pen.moveTo(0.1, 0.01);
    pen.lineTo(w - 0.02, 0.01);
    pen.lineTo(w - 0.02, h - 0.01);
    pen.lineTo(0.1, h - 0.01);
    pen.lineTo(0.02, h / 2 + 0.06);
    pen.lineTo(0.02, h / 2 - 0.06);
    pen.closePath();
    pen.fillStyle = '#efe2bf';
    pen.fill();
    pen.strokeStyle = 'rgba(120, 90, 40, 0.5)';
    pen.lineWidth = 0.006;
    pen.stroke();
    pen.beginPath();
    pen.arc(0.075, h / 2, 0.026, 0, Math.PI * 2);
    pen.fillStyle = '#d3c296';
    pen.fill();
    pen.beginPath();
    pen.arc(0.075, h / 2, 0.012, 0, Math.PI * 2);
    pen.fillStyle = '#1a1712';
    pen.fill();
    say(pen, kind, 0.15, 0.07, 0.05, ink, 800);
    lines.forEach((line, i) => say(pen, line, 0.15, 0.155 + i * 0.095, TEXT, '#2b2620', 600, { face: MONO }));
    if (sees) {
      let y = 0.14 + lines.length * 0.095 + 0.03;
      panel(pen, 0.15, y - 0.03, w - 0.2, 0.003, 0.001, 'rgba(120, 90, 40, 0.35)');
      say(pen, sees.title, 0.15, y + 0.02, 0.048, '#5b4a2a', 800);
      y += 0.075;
      for (const [name, value, optIn] of sees.rows) {
        const named = say(pen, name, 0.15, y, 0.05, optIn ? '#8a7a5a' : '#2b2620', 700, { italic: optIn });
        say(pen, value, 0.15 + named + 0.05, y, 0.05, optIn ? '#8a7a5a' : '#3d3426', 600, { italic: optIn, max: w - named - 0.3 });
        y += ROW;
      }
      say(pen, sees.foot, 0.15, y + 0.005, 0.042, '#7a6a4a', 600, { italic: true });
    } else panel(pen, 0.15, h - 0.035, Math.min(0.5, w - 0.25), 0.004, 0.002, 'rgba(120, 90, 40, 0.25)');
  });
}

export class Parcel extends Group {
  /** The tag with the message. */
  readonly tag: Card | null;
  private readonly box = new Group();

  constructor(parts: ParcelParts, label: Label | null) {
    super();
    this.add(this.box);
    for (const [geometry, material, rx, rz, x] of parts.pieces) {
      const mesh = new Mesh(geometry, material);
      mesh.rotation.set(rx, 0, rz);
      mesh.position.set(x, rx ? H / 2 + 0.012 : 0, 0);
      if (rx) mesh.scale.set(1, 0.6, 1);
      mesh.castShadow = true;
      this.box.add(mesh);
    }
    this.tag = label && tagCard(label);
    this.visible = false;
  }

  /**
   * Puts the parcel at `at`, as much shown as `much`. `side` hangs the tag right of the parcel (1), left of it (-1), or
   * under it (0, on a phone, where the lines being written stand over his cap); `label` is how much the tag shows.
   */
  place(at: Vector3, much: number, right: Vector3, up: Vector3, zoom: number, side: 1 | 0 | -1 = 1, label = much) {
    this.visible = much > 0.01;
    this.position.copy(at);
    this.box.scale.setScalar(Math.max(0.001, much));
    const tag = this.tag;
    if (!tag) return;
    if (side) tag.position.copy(at).addScaledVector(right, side * (0.12 + (tag.w * zoom) / 2)).addScaledVector(up, -0.03);
    else tag.position.copy(at).addScaledVector(up, -0.1 - (tag.h * zoom) / 2);
    tag.show(label);
    if (tag.visible) tag.scale.multiplyScalar(zoom);
  }
}

/** What every parcel of a run is made of, made once: kraft paper, twine, and the shapes they wrap. */
export class ParcelParts {
  readonly pieces: readonly (readonly [BoxGeometry | TorusGeometry, Material, number, number, number])[];

  constructor(kit: Kit) {
    const kraft = kit.keep(
      drawn(512, 512, (pen, w, h) => {
        paperGrain(pen, w, h, '#b48a5a', 1.5);
        pen.strokeStyle = 'rgba(70,45,20,0.18)';
        for (let i = 0; i < 40; i++) {
          const y = hash(i * 2) * h;
          pen.lineWidth = 1 + hash(i) * 2;
          pen.beginPath();
          pen.moveTo(0, y);
          pen.bezierCurveTo(w / 3, y + 20 * (hash(i * 4) - 0.5), (2 * w) / 3, y - 20 * (hash(i * 5) - 0.5), w, y + 10 * (hash(i * 6) - 0.5));
          pen.stroke();
        }
      }),
    );
    const paper = kit.skin('#ffffff', { map: kraft, roughness: 0.8, clearcoat: 0.05 });
    const twine = kit.skin('#efe4cf', { roughness: 0.95, clearcoat: 0 });
    const bow = kit.keep(new TorusGeometry(0.022, 0.004, 8, 20));
    this.pieces = [
      [kit.keep(new BoxGeometry(W, H, D)), paper, 0, 0, 0],
      [kit.keep(new BoxGeometry(W + 0.004, H + 0.004, 0.008)), twine, 0, 0, 0],
      [kit.keep(new BoxGeometry(0.008, H + 0.004, D + 0.004)), twine, 0, 0, 0],
      [bow, twine, Math.PI / 2, -0.5, -0.02],
      [bow, twine, Math.PI / 2, 0.5, 0.02],
    ];
  }
}
