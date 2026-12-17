/** The search tool: a brass magnifying glass with an ebony handle, lying on the table. While it works it lifts and looks. */
import { Group, LatheGeometry, SphereGeometry, TorusGeometry, Vector2 } from 'three';
import type { DeskObject } from './registry';
import { brass, glass } from '../../look/finishes';
import type { Materials } from '../../look/materials';

const R = 0.21;

export function magnifier(kit: Materials): DeskObject {
  const body = new Group();
  const lens = new Group();
  lens.position.y = 0.035;
  body.add(lens);
  const metal = brass(kit);
  kit.part(lens, new TorusGeometry(R, 0.022, 24, 128), metal).rotation.x = Math.PI / 2;
  /* the lens: two shallow caps, back to back */
  const [capH, clear] = [0.022, glass(kit, '#f4fbff', 0.2)];
  const capR = (R * R + capH * capH) / (2 * capH);
  for (const s of [1, -1]) {
    const cap = kit.part(lens, new SphereGeometry(capR, 96, 12, 0, Math.PI * 2, 0, Math.asin(R / capR)), clear, [0, -s * (capR - capH), 0]);
    if (s < 0) cap.rotation.x = Math.PI;
    cap.castShadow = false;
  }
  const handle = new Group();
  handle.position.set(R + 0.02, 0, 0);
  handle.rotation.z = -Math.PI / 2;
  lens.add(handle);
  kit.part(handle, new LatheGeometry([[0.02, 0], [0.022, 0.06], [0.03, 0.08], [0.026, 0.1]].map(([x, y]) => new Vector2(x!, y!)), 32), metal);
  const grip = [[0.026, 0.1], [0.034, 0.16], [0.032, 0.3], [0.036, 0.36], [0.03, 0.4], [0.02, 0.41], [0, 0.415]].map(([x, y]) => new Vector2(x!, y!));
  kit.part(handle, new LatheGeometry(grip, 32), kit.skin('#1a1310', { roughness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.1 }));
  return {
    body,
    lies: true,
    work(much, clock) {
      lens.position.y = 0.035 + much * 0.12;
      lens.rotation.z = much * (0.5 + 0.08 * Math.sin(clock * 3));
      lens.rotation.y = much * 0.25 * Math.sin(clock * 1.7);
    },
  };
}
