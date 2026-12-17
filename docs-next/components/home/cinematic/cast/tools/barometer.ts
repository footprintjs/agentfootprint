/**
 * The weather tool: a brass aneroid barometer on a walnut stand. Its needle is its work: it swings across the dial
 * while the tool runs, and settles where it was.
 */
import { BoxGeometry, CircleGeometry, CylinderGeometry, Group, LatheGeometry, SphereGeometry, TorusGeometry, Vector2 } from 'three';
import type { DeskObject } from './registry';
import { brass, glass, steel, walnut } from '../../look/finishes';
import type { Materials } from '../../look/materials';
import { SERIF, drawn } from '../../look/paper';

const R = 0.3;
const REST = -0.55;

function dial() {
  return drawn(1024, 1024, (pen, w) => {
    const c = w / 2;
    const face = pen.createRadialGradient(c, c * 0.85, 40, c, c, c);
    face.addColorStop(0, '#fbf6e9');
    face.addColorStop(1, '#e6dcc4');
    pen.fillStyle = face;
    pen.fillRect(0, 0, w, w);
    pen.strokeStyle = pen.fillStyle = '#2a2318';
    for (const [r, line] of [[440, 3], [360, 1.5]] as const) {
      pen.lineWidth = line;
      pen.beginPath();
      pen.arc(c, c, r, 0, Math.PI * 2);
      pen.stroke();
    }
    /* the scale: 28 to 31 inches over three quarters of a turn */
    const [a0, a1] = [Math.PI * 0.75, Math.PI * 2.25];
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    for (let i = 0; i <= 150; i++) {
      const a = a0 + ((a1 - a0) * i) / 150;
      const [major, mid] = [i % 50 === 0, i % 10 === 0];
      pen.lineWidth = major ? 5 : mid ? 3 : 1.5;
      pen.beginPath();
      pen.moveTo(c + Math.cos(a) * 440, c + Math.sin(a) * 440);
      pen.lineTo(c + Math.cos(a) * (major ? 392 : mid ? 404 : 420), c + Math.sin(a) * (major ? 392 : mid ? 404 : 420));
      pen.stroke();
      if (major) {
        pen.font = `600 46px ${SERIF}`;
        pen.fillText(String(28 + i / 50), c + Math.cos(a) * 330, c + Math.sin(a) * 330);
      }
    }
    pen.font = `700 42px ${SERIF}`;
    for (const [word, k] of [['STORMY', 0.04], ['RAIN', 0.25], ['CHANGE', 0.5], ['FAIR', 0.75], ['VERY DRY', 0.96]] as const) {
      const a = a0 + (a1 - a0) * k;
      pen.fillText(word, c + Math.cos(a) * 235, c + Math.sin(a) * 235 + (k === 0.5 ? 18 : 0));
    }
    pen.font = `italic 400 34px ${SERIF}`;
    pen.fillText('Barometer', c, c + 160);
  });
}

export function barometer(kit: Materials): DeskObject {
  const body = new Group();
  const [metal, wood] = [brass(kit), walnut(kit)];
  kit.part(body, new BoxGeometry(0.62, 0.09, 0.32), wood, [0, 0.045, 0]);
  kit.part(body, new BoxGeometry(0.52, 0.02, 0.24), wood, [0, 0.1, 0]);
  for (const s of [-1, 1]) kit.part(body, new BoxGeometry(0.03, 0.26, 0.05), metal, [s * 0.2, 0.22, -0.04]).rotation.z = s * 0.35;
  const head = new Group();
  head.position.set(0, 0.42, 0);
  head.rotation.x = -0.12;
  body.add(head);
  const drum = [[0, -0.06], [R * 0.96, -0.06], [R, -0.045], [R, 0.02], [R * 0.97, 0.03]].map(([x, y]) => new Vector2(x!, y!));
  kit.part(head, new LatheGeometry(drum, 96), metal).rotation.x = Math.PI / 2;
  kit.part(head, new TorusGeometry(R * 0.95, 0.026, 24, 128), metal, [0, 0, 0.035]);
  kit.part(head, new CircleGeometry(R * 0.93, 96), kit.skin('#ffffff', { map: kit.keep(dial()), roughness: 0.55, clearcoat: 0.2 }), [0, 0, 0.012]);
  /* the needles: a blued steel pointer that moves, and a brass set hand that stays */
  const pointer = new Group();
  pointer.position.z = 0.02;
  pointer.rotation.z = REST;
  head.add(pointer);
  const blue = steel(kit);
  kit.part(pointer, new BoxGeometry(0.008, R * 0.82, 0.004), blue, [0, R * 0.3, 0]);
  kit.part(pointer, new BoxGeometry(0.014, 0.07, 0.004), blue, [0, -0.045, 0]);
  const set = new Group();
  set.position.z = 0.028;
  set.rotation.z = 0.35;
  head.add(set);
  kit.part(set, new BoxGeometry(0.006, R * 0.7, 0.003), metal, [0, R * 0.32, 0]);
  kit.part(head, new CylinderGeometry(0.02, 0.02, 0.02, 24), metal, [0, 0, 0.035]).rotation.x = Math.PI / 2;
  const dome = kit.part(head, new SphereGeometry(R * 1.6, 64, 16, 0, Math.PI * 2, 0, 0.62), glass(kit), [0, 0, 0.04 - R * 1.6 * Math.cos(0.62)]);
  dome.rotation.x = Math.PI / 2;
  dome.castShadow = false;
  return {
    body,
    lies: false,
    work(much, clock) {
      pointer.rotation.z = REST + much * (0.9 * Math.sin(clock * 2.3) + 0.25 * Math.sin(clock * 7.1));
    },
  };
}
