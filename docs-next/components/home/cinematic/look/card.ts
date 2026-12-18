/**
 * A flat card of words in the scene: a plane with its own canvas (ink.ts). A card that `faces` turns to the camera
 * every frame and draws over the set, like a subtitle placed in the room. (The record's lines are not cards: they
 * are the header's, HTML over the canvas.)
 */
import { DoubleSide, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion } from 'three';
import { ease } from '../motion/math';
import { sheet, type Pen } from './ink';

const turned = new Quaternion();

export class Card extends Mesh<PlaneGeometry, MeshBasicMaterial> {
  constructor(
    readonly w: number,
    readonly h: number,
    draw: (pen: Pen) => void,
    readonly faces = true,
  ) {
    super(
      new PlaneGeometry(w, h),
      new MeshBasicMaterial({ map: sheet(w, h, draw), transparent: true, depthWrite: false, depthTest: !faces, toneMapped: false, side: DoubleSide }),
    );
    this.renderOrder = faces ? 20 : 10;
    this.visible = false;
  }

  /** Shows the card as much as `much` (0 hidden, 1 whole); `pop` makes it grow into place. */
  show(much: number, pop = true) {
    this.visible = much > 0.01;
    this.material.opacity = Math.min(1, much * 1.4);
    this.scale.setScalar(pop ? Math.max(0.001, 0.6 + 0.4 * ease.back(much)) : 1);
  }

  /** Turns to the camera, whatever its parent's turn. */
  face(view: Quaternion) {
    if (!this.faces) return;
    if (this.parent) this.quaternion.copy(this.parent.getWorldQuaternion(turned).invert().multiply(view));
    else this.quaternion.copy(view);
  }

  dispose() {
    this.material.map?.dispose();
    this.material.dispose();
    this.geometry.dispose();
  }
}
