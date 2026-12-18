/**
 * How a message is carried: a small parcel in kraft paper and twine, with its luggage tag (tag.ts). The tag turns to
 * the camera so it can be read.
 */
import { BoxGeometry, Group, Mesh, TorusGeometry, Vector3, type Material, type Object3D } from 'three';
import type { Card } from '../look/card';
import type { Materials } from '../look/materials';
import { drawn, paperGrain } from '../look/paper';
import { hash } from '../motion/math';
import { hangAt, hangOf, type Hang } from './hang';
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

  /** Packs something with the parcel (a note clipped to it): it travels and shows with the box. */
  clip(thing: Object3D) {
    this.box.add(thing);
  }

  /**
   * Which side the tag can hang on at `at` without covering any of `keepOut` (things in the room, each a ball:
   * where, and how big), as the camera sees them, trying the sides in `prefer` in turn.
   */
  clearSide(at: Vector3, right: Vector3, up: Vector3, zoom: number, keepOut: readonly { readonly at: Vector3; readonly r: number; readonly weight?: number }[], prefer?: readonly Hang[]): Hang {
    if (!this.tag) return 'right';
    const d = new Vector3();
    const discs = keepOut.map((k) => (d.subVectors(k.at, at), { x: d.dot(right), y: d.dot(up), r: k.r, weight: k.weight ?? 1 }));
    return hangOf(this.tag.w * zoom, this.tag.h * zoom, discs, prefer);
  }

  /**
   * Puts the parcel at `at`, as much shown as `much`. `hang` is the tag's side of it (under, on a phone, where the lines
   * being written stand over his cap); `label` is how much the tag shows.
   */
  place(at: Vector3, much: number, right: Vector3, up: Vector3, zoom: number, hang: Hang = 'right', label = much) {
    this.visible = much > 0.01;
    this.position.copy(at);
    this.box.scale.setScalar(Math.max(0.001, much));
    const tag = this.tag;
    if (!tag) return;
    const [x, y] = hangAt(hang, tag.w * zoom, tag.h * zoom);
    tag.position.copy(at).addScaledVector(right, x).addScaledVector(up, y);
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
