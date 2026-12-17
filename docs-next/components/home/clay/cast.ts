/**
 * The pieces both internals films are made of: cards, the model's dashed words, the model's booth, the weather
 * station, the other tools on the ring, and the reading lens. Each piece is built once and handed back with what moves
 * on it; when it moves is each page's own (its scene/script.ts), so the pieces know nothing about any story.
 */
import { CircleGeometry, CylinderGeometry, Group, MeshStandardMaterial, SphereGeometry, TorusGeometry, type Object3D } from 'three';
import { DASH, GOLD, RING, X, onRing, type StationLook } from './floor';
import { INK, paint } from './kit';
import { ball, box, clay, put, solid, words, type V } from './models';
import { PAPER } from './record';
import { MONO, box as fill, say, sheet, wide, type Pen } from './sheet';

const RIGHT = Math.PI / 2;

let pen: Pen | null = null;
/** A 2D pen that only measures words. Made on first use: the page may render with no document. */
export const ruler = (): Pen => (pen ??= document.createElement('canvas').getContext('2d')!);

/** Words in lines no wider than `most`, on the floor's scale. */
export function wrap(text: string, size: number, weight: number, most: number) {
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const last = out.at(-1);
    if (last !== undefined && wide(ruler(), `${last} ${word}`, size, weight) <= most) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out;
}

/** A flat card on a clay slab, or, dashed, with no slab: the model's words are never solid. */
export function card(to: Object3D, [w, h]: readonly [number, number], draw: (pen: Pen) => void, { slab, dashed = false, at = [0, 0, 0] as V }: { slab?: string; dashed?: boolean; at?: V } = {}) {
  const one = put(to, new Group(), at);
  if (slab && !dashed) box(one, [w, h, 0.22], clay(slab), [0, 0, 0], 0.14);
  put(one, sheet(w, h, (pen) => {
    if (dashed) fill(pen, 0.03, 0.03, w - 0.06, h - 0.06, 'rgb(255 255 255 / 72%)', 0.22, DASH);
    draw(pen);
  }, dashed), [0, 0, 0.12]);
  return one;
}

/** The model's words: a dashed card with a name on it. */
export function speech(to: Object3D, text: string, mono: boolean) {
  const size = 0.3;
  const w = Math.max(3.4, wide(ruler(), text, size, 650, mono ? MONO : undefined) + 0.7);
  const h = 1.02;
  return card(to, [w, h], (pen) => {
    say(pen, 'the model’s words', 0.32, 0.27, 0.18, DASH, 750, undefined, { italic: true });
    say(pen, text, 0.32, 0.66, size, '#4b4860', 650, w - 0.6, { face: mono ? MONO : undefined });
  }, { dashed: true });
}

/**
 * The model: a round clay head on a stand. It speaks, and that is all it does. `draw` takes how much it speaks (0 to
 * 1): its halo turns faster and its eyes flicker.
 */
export function modelBooth(room: Group) {
  const shell = clay('#d9d3ee');
  box(room, [2.7, 1.75, 1.7], shell, [0, 0.88, 0], 0.3);
  words(room, 'Model (LLM)', 0.32, [0, 1.1, 0.87], '#3a3550');
  const head = put(room, new Group(), [0, 3.0, 0]);
  ball(head, 1.15, clay('#efeaff'), [0, 0, 0]);
  box(head, [1.55, 0.62, 0.5], paint(INK, { roughness: 0.25 }), [0, 0.05, 0.84], 0.24);
  const glow = paint('#9be7ff', { emissive: '#9be7ff', emissiveIntensity: 0.9 });
  const eyes = [-0.3, 0.3].map((x) => solid(head, new SphereGeometry(0.12, 16, 12), glow, [x, 0.07, 1.08]));
  const halo = solid(head, new TorusGeometry(1.42, 0.07, 10, 48), clay('#b8a9f5'), [0, 0.25, 0]);
  halo.rotation.x = RIGHT * 0.82;
  return {
    head,
    draw(clock: number, speaks: number) {
      halo.rotation.z = clock * (0.4 + speaks * 2.2);
      head.position.y = 3.0 + Math.sin(clock * 1.3) * 0.05;
      const blink = clock % 4.2 < 0.12 ? 0.15 : 1;
      for (const eye of eyes) eye.scale.set(1, blink * (1 + speaks * Math.abs(Math.sin(clock * 9)) * 0.35), 1);
    },
  };
}

/** The tool: a clay weather station. Its cups turn while it runs: `draw` takes how much it runs (0 to 1). */
export function weatherStation(room: Group) {
  box(room, [2.8, 1.9, 1.4], clay('#16b8a3'), [0, 0.95, 0], 0.26);
  solid(room, new CylinderGeometry(0.09, 0.11, 2.9, 14), clay(PAPER), [0, 3.35, 0]);
  const cups = put(room, new Group(), [0, 4.85, 0]);
  ball(cups, 0.16, clay(PAPER), [0, 0, 0]);
  const cupPaint = clay(GOLD);
  for (let i = 0; i < 3; i++) {
    const arm = put(cups, new Group(), [0, 0, 0]);
    arm.rotation.y = (i * Math.PI * 2) / 3;
    solid(arm, new CylinderGeometry(0.04, 0.04, 0.9, 8), clay(PAPER), [0.45, 0, 0]).rotation.z = RIGHT;
    const cup = solid(arm, new SphereGeometry(0.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), cupPaint, [0.9, 0, 0]);
    cup.rotation.z = RIGHT;
  }
  const vane = put(room, new Group(), [0, 5.3, 0]);
  solid(vane, new CylinderGeometry(0.03, 0.03, 0.5, 8), clay(PAPER), [0, 0, 0]);
  box(vane, [0.9, 0.06, 0.06], clay('#ff5c80'), [0, 0.2, 0], 0.02);
  return {
    draw(clock: number, runs: number) {
      cups.rotation.y = clock * (0.5 + runs * 9);
      vane.rotation.y = Math.sin(clock * 0.4) * 0.6;
    },
  };
}

/** Another registered tool's station on the ring, named by the run. Offered to the model on every call, never used here. */
export function spareStation(to: Object3D, deg: number, name: string, look: StationLook) {
  const { x, z } = onRing(deg);
  const room = put(to, new Group(), [x, 0, z]);
  room.rotation.y = Math.atan2(X.model - x, RING.z - z) * 0.35;
  const [base, light, dark] = [clay('#bdb7cc'), clay('#ddd9e6'), clay('#9d97b0')];
  box(room, [2.1, 1.35, 1.15], base, [0, 0.68, 0], 0.24);
  words(room, name, 0.3, [0, 0.95, 0.59], '#4b4560');
  solid(room, new CylinderGeometry(0.08, 0.1, 1.2, 12), light, [0, 1.95, 0]);
  const top = put(room, new Group(), [0, 3.0, 0]);
  if (look === 'search') {
    solid(top, new TorusGeometry(0.42, 0.1, 12, 32), dark, [0, 0.1, 0]);
    solid(top, new CircleGeometry(0.4, 28), new MeshStandardMaterial({ color: '#e8f1ff', transparent: true, opacity: 0.4, depthWrite: false }), [0, 0.1, 0]);
    solid(top, new CylinderGeometry(0.07, 0.08, 0.6, 10), dark, [0.42, -0.36, 0]).rotation.z = Math.PI / 4;
  } else if (look === 'files') {
    for (let i = 0; i < 3; i++) {
      box(top, [1.15, 0.78, 0.08], i === 2 ? light : base, [i * 0.08, i * 0.07, -0.12 + i * 0.12], 0.05);
      box(top, [0.42, 0.14, 0.08], dark, [-0.3 + i * 0.08, 0.43 + i * 0.07, -0.12 + i * 0.12], 0.04);
    }
  } else if (look === 'calendar') {
    box(top, [1.2, 1.0, 0.16], light, [0, 0, 0], 0.08);
    box(top, [1.2, 0.26, 0.2], dark, [0, 0.38, 0], 0.08);
    for (const ring of [-0.3, 0.3]) solid(top, new CylinderGeometry(0.05, 0.05, 0.3, 8), base, [ring, 0.56, 0]);
    for (let i = 0; i < 6; i++) box(top, [0.22, 0.16, 0.04], base, [-0.35 + (i % 3) * 0.35, 0.02 - Math.floor(i / 3) * 0.28, 0.09], 0.03);
  } else if (look === 'notes') {
    box(top, [0.95, 1.15, 0.1], light, [0, 0, 0], 0.05).rotation.z = 0.12;
    for (let i = 0; i < 4; i++) box(top, [0.62, 0.06, 0.04], dark, [0.02 - i * 0.03, 0.3 - i * 0.2, 0.06], 0.02).rotation.z = 0.12;
    solid(top, new CylinderGeometry(0.05, 0.05, 0.9, 10), clay(GOLD), [0.55, -0.05, 0.12]).rotation.z = -0.5;
  } else {
    solid(top, new CylinderGeometry(0.55, 0.55, 0.16, 28), light, [0, 0, 0]).rotation.x = RIGHT;
    solid(top, new TorusGeometry(0.55, 0.07, 10, 28), dark, [0, 0, 0]);
    box(top, [0.08, 0.42, 0.05], dark, [0.1, 0.12, 0.1], 0.02).rotation.z = -0.5;
  }
  return room;
}

/** The reading lens: it reads the board's lines, and nothing else. */
export function lens(to: Object3D) {
  const one = put(to, new Group(), [0, 0, 0]);
  solid(one, new TorusGeometry(0.78, 0.13, 14, 40), clay(GOLD), [0, 0, 0]);
  const glass = new MeshStandardMaterial({ color: '#cfe8ff', transparent: true, opacity: 0.32, roughness: 0.1, depthWrite: false });
  const disc = solid(one, new CircleGeometry(0.76, 40), glass, [0, 0, 0]);
  disc.castShadow = false;
  const handle = solid(one, new CylinderGeometry(0.1, 0.12, 1.3, 12), clay('#6747cb'), [0.95, -0.95, 0]);
  handle.rotation.z = Math.PI / 4;
  return one;
}
