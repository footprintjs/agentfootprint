/** The notes tool: a yellow legal pad with a pencil on it. While it works the pencil writes. */
import { BoxGeometry, CylinderGeometry, Group, PlaneGeometry } from 'three';
import type { DeskObject } from './desk';
import type { Kit } from './kit';
import { hash } from './math';
import { drawn, paperGrain } from './paper';

const [W, D, L] = [0.52, 0.74, 0.62];

export function notepad(kit: Kit): DeskObject {
  const body = new Group();
  const pad = kit.keep(
    drawn(720, 1024, (pen, w, h) => {
      paperGrain(pen, w, h, '#f6e78a', 0.6);
      pen.strokeStyle = 'rgba(70,120,190,0.55)';
      pen.lineWidth = 2;
      for (let y = 150; y < h - 20; y += 36) {
        pen.beginPath();
        pen.moveTo(0, y);
        pen.lineTo(w, y);
        pen.stroke();
      }
      pen.strokeStyle = 'rgba(200,60,60,0.7)';
      for (const x of [96, 104]) {
        pen.beginPath();
        pen.moveTo(x, 0);
        pen.lineTo(x, h);
        pen.stroke();
      }
      /* a few light pencil lines, not words */
      pen.strokeStyle = 'rgba(60,60,70,0.55)';
      pen.lineWidth = 2.4;
      for (let row = 0; row < 4; row++) {
        const y = 176 + 36 * row;
        const end = 120 + (row === 3 ? 230 : 380 + hash(row) * 140);
        pen.beginPath();
        pen.moveTo(120, y);
        for (let x = 120; x < end; x += 6) pen.lineTo(x, y - 6 * Math.abs(Math.sin(x * 0.21 + row)));
        pen.stroke();
      }
    }),
  );
  kit.part(body, new BoxGeometry(W, 0.03, D), kit.skin('#efe1a0', { roughness: 0.9, clearcoat: 0 }), [0, 0.015, 0]);
  kit.part(body, new PlaneGeometry(W, D - 0.05), kit.skin('#ffffff', { map: pad, roughness: 0.85, clearcoat: 0 }), [0, 0.0305, 0.025]).rotation.x = -Math.PI / 2;
  kit.part(body, new BoxGeometry(W + 0.004, 0.036, 0.06), kit.skin('#7a2a24', { roughness: 0.6, clearcoat: 0.2 }), [0, 0.018, -D / 2 + 0.03]);
  const pencil = new Group();
  pencil.position.set(0.05, 0.045, 0.06);
  pencil.rotation.y = 0.5;
  body.add(pencil);
  const along = (geometry: CylinderGeometry, skin: Parameters<Kit['part']>[2], x: number, tip = 1) => (kit.part(pencil, geometry, skin, [x, 0, 0]).rotation.z = (tip * Math.PI) / 2);
  along(new CylinderGeometry(0.014, 0.014, L, 6), kit.skin('#f2b51c', { roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.15 }), 0);
  along(new CylinderGeometry(0.0035, 0.014, 0.07, 24), kit.skin('#e3c08f', { roughness: 0.8, clearcoat: 0 }), L / 2 + 0.035, -1);
  along(new CylinderGeometry(0.0004, 0.0035, 0.018, 12), kit.skin('#2a2a2e', { metalness: 0.4, roughness: 0.4 }), L / 2 + 0.079, -1);
  along(new CylinderGeometry(0.0145, 0.0145, 0.05, 24), kit.skin('#b8b8bd', { metalness: 1, roughness: 0.3, envMapIntensity: 4 }), -L / 2 - 0.025);
  along(new CylinderGeometry(0.0135, 0.0135, 0.04, 24), kit.skin('#e88c8c', { roughness: 0.9, clearcoat: 0 }), -L / 2 - 0.07);
  return {
    body,
    lies: true,
    work(much, clock) {
      pencil.position.set(0.05 + much * 0.06 * Math.sin(clock * 9), 0.045 + much * 0.03, 0.06 + much * 0.05 * Math.sin(clock * 1.3));
      pencil.rotation.z = much * 0.35;
    },
  };
}
