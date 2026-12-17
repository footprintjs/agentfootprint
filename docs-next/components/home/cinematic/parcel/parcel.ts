/**
 * How a message is carried: a small parcel in kraft paper and twine, with its luggage tag (tag.ts). The tag turns to
 * the camera so it can be read.
 */
import { BoxGeometry, Group, Mesh, TorusGeometry, type Material, type Vector3 } from 'three';
import type { Card } from '../look/card';
import type { Materials } from '../look/materials';
import { drawn, paperGrain } from '../look/paper';
import { hash } from '../motion/math';
import { tagCard, type Label } from './tag';

const [W, H, D] = [0.2, 0.13, 0.16];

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

  constructor(kit: Materials) {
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
