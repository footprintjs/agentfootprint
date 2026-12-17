/**
 * Any tool the kit has no object for: a plain walnut box with a brass plate engraved with the tool's name. While it
 * works its lid lifts a little and a warm light shows in the gap.
 */
import { BoxGeometry, Group } from 'three';
import { brass, walnut } from '../../look/finishes';
import type { Materials } from '../../look/materials';
import { SERIF, drawn } from '../../look/paper';
import type { DeskObject } from './registry';

const [W, H, D] = [0.5, 0.26, 0.36];

function plate(name: string) {
  return drawn(512, 160, (pen, w, h) => {
    pen.fillStyle = '#c9a35a';
    pen.fillRect(0, 0, w, h);
    pen.strokeStyle = 'rgba(60, 40, 10, 0.55)';
    pen.lineWidth = 6;
    pen.strokeRect(10, 10, w - 20, h - 20);
    pen.fillStyle = 'rgba(55, 36, 8, 0.85)';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.font = `600 84px ${SERIF}`;
    const fit = Math.min(1, (w - 70) / Math.max(1, pen.measureText(name).width));
    pen.font = `600 ${Math.floor(84 * fit)}px ${SERIF}`;
    pen.fillText(name, w / 2, h / 2 + 4);
  });
}

export function engravedBox(kit: Materials, name: string): DeskObject {
  const body = new Group();
  const wood = walnut(kit, '#8a5e40', 0.4, 0.3);
  kit.part(body, new BoxGeometry(W, H, D), wood, [0, H / 2, 0]);
  const lid = new Group();
  lid.position.set(0, H, -D / 2);
  body.add(lid);
  kit.part(lid, new BoxGeometry(W + 0.02, 0.04, D + 0.02), wood, [0, 0.02, D / 2]);
  kit.part(body, new BoxGeometry(W * 0.62, H * 0.42, 0.006), kit.skin('#ffffff', { map: kit.keep(plate(name)), metalness: 0.9, roughness: 0.32 }), [0, H * 0.48, D / 2 + 0.004]);
  kit.part(body, new BoxGeometry(0.05, 0.03, 0.012), brass(kit), [0, H - 0.02, D / 2 + 0.008]);
  const glow = kit.glow('#ffd48a', 0.5, 0);
  glow.position.set(0, H + 0.03, 0);
  body.add(glow);
  return {
    body,
    lies: false,
    work(much, clock) {
      lid.rotation.x = -much * (0.32 + 0.04 * Math.sin(clock * 5));
      glow.material.opacity = 0.7 * much;
    },
  };
}
