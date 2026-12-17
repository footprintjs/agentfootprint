/**
 * A parcel: how the framework carries a message from where it was made to where it goes. Its label shows the message
 * itself, as the run holds it (the tool call's arguments, the tool's answer), cut short with "…" when long.
 */
import { BoxGeometry, Group, Vector3, type Sprite } from 'three';
import { parcelLabel } from './bubbles';
import type { Card } from './card';
import type { Kit } from './kit';

export class Parcel extends Group {
  readonly label: Card;
  private readonly box = new Group();
  private readonly glow: Sprite;

  constructor(kit: Kit, kind: string, message: string, tone: string) {
    super();
    this.add(this.box);
    const paper = kit.skin(tone, { roughness: 0.35, clearcoat: 0.6, emissive: tone, emissiveIntensity: 0.25 });
    const ribbon = kit.skin('#fff6e0', { roughness: 0.3, clearcoat: 0.5 });
    kit.part(this.box, new BoxGeometry(0.1, 0.075, 0.08), paper);
    kit.part(this.box, new BoxGeometry(0.104, 0.079, 0.016), ribbon);
    kit.part(this.box, new BoxGeometry(0.016, 0.079, 0.084), ribbon);
    this.glow = kit.glow(tone, 0.42, 0.5);
    this.add(this.glow);
    this.label = parcelLabel(kind, message, tone);
    this.visible = false;
  }

  /** Puts the parcel at `at`, shown as much as `much`; its label floats above it. */
  place(at: Vector3, much: number, clock: number) {
    this.visible = much > 0.01;
    this.position.copy(at);
    this.box.rotation.y = clock * 0.8;
    this.box.scale.setScalar(Math.max(0.001, much));
    this.glow.material.opacity = 0.5 * much;
    this.label.position.copy(at).add(new Vector3(0, 0.2 + this.label.h / 2, 0));
    this.label.show(much);
  }
}
