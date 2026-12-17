/**
 * A note clipped to a parcel before it leaves where it was packed: a small card with a brass paper clip, showing the
 * note's own words, and a label over it that says who wrote it. The page gives the words and the label's text; a note
 * that the sender's own code adds belongs on the parcel from the moment it is packed, never added on the way.
 */
import { CatmullRomCurve3, Group, Mesh, PlaneGeometry, TubeGeometry, Vector3 } from 'three';
import { Card } from '../look/card';
import { MONO, panel, say, wide } from '../look/ink';
import type { Materials } from '../look/materials';
import { drawn, paperGrain } from '../look/paper';

const [W, H] = [0.17, 0.1];

/** The card, on a parcel's front face, a little turned, its top above the parcel's edge. `lines`: one or two. */
export function noteCard(kit: Materials, lines: readonly string[]): Group {
  const group = new Group();
  const face = kit.keep(
    drawn(600, 340, (pen, w, h) => {
      paperGrain(pen, w, h, '#fbf7ea', 0.3);
      pen.strokeStyle = '#8a5a00';
      pen.lineWidth = 10;
      pen.strokeRect(10, 10, w - 20, h - 20);
      pen.fillStyle = '#5a3c00';
      pen.textBaseline = 'middle';
      lines.slice(0, 2).forEach((line, i) => {
        pen.font = `700 52px ${MONO}`;
        const size = Math.min(60, (52 * (w - 150)) / Math.max(1, pen.measureText(line).width));
        pen.font = `700 ${size}px ${MONO}`;
        pen.fillText(line, 120, h * (0.38 + i * 0.3));
      });
    }),
  );
  const card = new Mesh(kit.keep(new PlaneGeometry(W, H)), kit.skin('#ffffff', { map: face, roughness: 0.8, clearcoat: 0, emissive: '#ffffff', emissiveMap: face, emissiveIntensity: 0.25 }));
  card.castShadow = true;
  group.add(card);
  /* a brass paper clip over the card's top edge */
  const clip = new CatmullRomCurve3(
    [
      [0.012, -0.02, 0.003],
      [0.012, 0.045, 0.003],
      [-0.012, 0.045, 0.003],
      [-0.012, -0.03, 0.003],
      [0.004, -0.03, 0.003],
      [0.004, 0.035, -0.004],
      [-0.004, 0.035, -0.004],
      [-0.004, -0.01, -0.004],
    ].map(([x, y, z]) => new Vector3(x, y, z)),
    false,
    'catmullrom',
    0.1,
  );
  kit.part(group, new TubeGeometry(clip, 80, 0.0018, 6), kit.skin('#d4a95e', { metalness: 1, roughness: 0.25, envMapIntensity: 4 }), [-W * 0.36, H / 2 - 0.015, 0.002]);
  group.position.set(0.02, 0.04, 0.082);
  group.rotation.z = -0.14;
  return group;
}

/** How far the label's pointer reaches down below its box. */
export const POINTER = 0.27;

/** How far the label's pointer tip sits in from the end it is at. */
export const TIP = 0.05;

/**
 * The label over the note: who wrote it, with a pointer down to the card from its `end` (so the label reaches away
 * from that end: put the pointer on the side of whatever the label must not cover).
 */
export function noteLabel(text: string, end: 'left' | 'right' = 'right'): Card {
  const w = wide(text, 0.062, 700) + 0.12;
  const box = 0.12;
  const h = box + POINTER;
  const at = (x: number) => (end === 'right' ? x : w - x);
  return new Card(w, h, (pen) => {
    panel(pen, 0.01, 0.01, w - 0.02, box - 0.01, 0.04, 'rgba(26, 20, 8, 0.9)', '#f3c35b', 0.008);
    pen.beginPath();
    pen.moveTo(at(w - 0.15), box - 0.004);
    pen.lineTo(at(w - TIP), h - 0.004);
    pen.lineTo(at(w - 0.1), box - 0.004);
    pen.fillStyle = '#f3c35b';
    pen.fill();
    say(pen, text, 0.06, box / 2 + 0.005, 0.062, '#fbe7b2', 700);
  });
}
