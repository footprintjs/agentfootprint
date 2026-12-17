/** The calendar tool: a flip desk calendar on a leather tent. While it works its pages riffle. */
import { BoxGeometry, Group, PlaneGeometry, TorusGeometry } from 'three';
import type { DeskObject } from './desk';
import type { Kit } from './kit';
import { SERIF, drawn, paperGrain } from './paper';

const [W, H, LEAN] = [0.46, 0.52, 0.32];

export function calendar(kit: Kit): DeskObject {
  const body = new Group();
  const leather = kit.skin('#2a1f1a', { roughness: 0.55, clearcoat: 0.3 });
  const page = kit.keep(
    drawn(640, 720, (pen, w, h) => {
      paperGrain(pen, w, h, '#f7f4ee', 0.5);
      pen.fillStyle = '#b8332e';
      pen.fillRect(0, 0, w, 150);
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      pen.fillStyle = '#fff6ee';
      pen.font = `600 64px ${SERIF}`;
      pen.fillText('DECEMBER', w / 2, 82);
      pen.fillStyle = '#1d1d22';
      pen.font = `500 330px ${SERIF}`;
      pen.fillText('17', w / 2, 420);
    }),
  );
  const plain = kit.skin('#eeeae2', { roughness: 0.9, clearcoat: 0 });
  const front = new Group();
  front.position.set(0, 0, 0.16);
  front.rotation.x = -LEAN;
  body.add(front);
  kit.part(front, new BoxGeometry(W + 0.04, H + 0.02, 0.012), leather, [0, H / 2, -0.008]);
  for (let i = 0; i < 6; i++) kit.part(front, new BoxGeometry(W - 0.002, H - 0.03, 0.002), plain, [0, H / 2 - 0.01, i * 0.002]);
  /* the top page, which lifts on the binding while the tool works */
  const leaf = new Group();
  leaf.position.set(0, H - 0.01, 0.0135);
  front.add(leaf);
  kit.part(leaf, new PlaneGeometry(W, H - 0.03), kit.skin('#ffffff', { map: page, roughness: 0.8, clearcoat: 0 }), [0, -(H - 0.03) / 2, 0]).castShadow = false;
  const back = new Group();
  back.position.set(0, 0, -0.16);
  back.rotation.x = LEAN;
  body.add(back);
  kit.part(back, new BoxGeometry(W + 0.04, H + 0.02, 0.012), leather, [0, H / 2, 0]);
  const wire = kit.skin('#c9c9cf', { metalness: 1, roughness: 0.25, envMapIntensity: 4 });
  for (let i = 0; i < 13; i++) kit.part(body, new TorusGeometry(0.018, 0.0035, 8, 20), wire, [-W / 2 + 0.03 + i * ((W - 0.06) / 12), Math.cos(LEAN) * H + 0.005, 0]).rotation.y = Math.PI / 2;
  return {
    body,
    lies: false,
    work(much, clock) {
      leaf.rotation.x = much * (0.6 + 0.5 * Math.abs(Math.sin(clock * 4)));
    },
  };
}
