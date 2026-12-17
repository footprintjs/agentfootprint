/** The files tool: a manila folder with papers in it. While it works its cover lifts. */
import { BoxGeometry, DoubleSide, Group, PlaneGeometry } from 'three';
import type { DeskObject } from './desk';
import type { Kit } from './kit';
import { hash } from './math';
import { drawn, paperGrain } from './paper';

const [W, D] = [0.78, 0.58];

export function folder(kit: Kit): DeskObject {
  const body = new Group();
  const manila = kit.keep(drawn(1024, 768, (pen, w, h) => paperGrain(pen, w, h, '#dcbf86', 1.2)));
  const card = kit.skin('#ffffff', { map: manila, roughness: 0.85, clearcoat: 0, side: DoubleSide });
  const typed = kit.keep(
    drawn(768, 1024, (pen, w, h) => {
      paperGrain(pen, w, h, '#f6f3ec', 0.5);
      pen.fillStyle = 'rgba(40,44,60,0.55)';
      for (let i = 0; i < 26; i++) pen.fillRect(80, 140 + i * 30, (0.55 + hash(i * 3) * 0.35) * (w - 160), 7);
      pen.fillStyle = 'rgba(40,44,60,0.8)';
      pen.fillRect(80, 70, 300, 18);
    }),
  );
  const paper = kit.skin('#ffffff', { map: typed, roughness: 0.9, clearcoat: 0, side: DoubleSide });
  kit.part(body, new BoxGeometry(W, 0.006, D), card, [0, 0.003, 0]);
  kit.part(body, new BoxGeometry(0.24, 0.006, 0.06), card, [-0.18, 0.003, -D / 2 - 0.03]);
  for (let i = 0; i < 4; i++) {
    const sheet = kit.part(body, new PlaneGeometry(W * 0.9, D * 0.92), paper, [0.01 + i * 0.006, 0.008 + i * 0.003, 0.02 - i * 0.004]);
    sheet.rotation.set(-Math.PI / 2, 0, -0.02 + i * 0.018);
  }
  /* the front cover, hinged at the back edge, a little open */
  const cover = new Group();
  cover.position.set(0, 0.012, -D / 2);
  body.add(cover);
  kit.part(cover, new BoxGeometry(W, 0.006, D * 0.94), card, [0, 0, D * 0.47]);
  return {
    body,
    lies: true,
    work(much, clock) {
      cover.rotation.x = -0.12 - much * (0.9 + 0.05 * Math.sin(clock * 2));
    },
  };
}
