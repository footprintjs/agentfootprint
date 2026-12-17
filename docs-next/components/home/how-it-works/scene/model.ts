/**
 * The model: a porcelain figure in the middle of the table with a dark face and violet eyes, a ring of light over its
 * head. It reads what the framework brings it, thinks, and speaks. It never holds a pen: nothing it says reaches the
 * record except through the framework.
 */
import { CylinderGeometry, Group, LatheGeometry, SphereGeometry, TorusGeometry, Vector2, type MeshPhysicalMaterial, type Sprite } from 'three';
import { MODEL } from './palette';
import type { Kit } from './kit';

export class ModelFigure extends Group {
  private readonly eyes: MeshPhysicalMaterial;
  private readonly ring: Group;
  private readonly halo: MeshPhysicalMaterial;
  private readonly aura: Sprite;
  private readonly look = new Group();

  constructor(kit: Kit) {
    super();
    const shell = kit.skin('#ece8f4', { roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.18, sheen: 0.4, sheenColor: '#c9b8ff' });
    const dark = kit.skin('#0d0c16', { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04 });
    kit.part(this, new CylinderGeometry(0.34, 0.37, 0.05, 48), kit.skin('#15131f', { roughness: 0.25, clearcoat: 0.8, metalness: 0.2 }), [0, 0.025, 0]);
    const robe = [[0, 0], [0.25, 0], [0.26, 0.03], [0.22, 0.17], [0.15, 0.33], [0.12, 0.4], [0.06, 0.44], [0, 0.45]].map(([x, y]) => new Vector2(x!, y!));
    kit.part(this, new LatheGeometry(robe, 40), shell, [0, 0.05, 0]);
    kit.part(this, new TorusGeometry(0.11, 0.022, 10, 32), kit.skin(MODEL, { roughness: 0.3, emissive: MODEL, emissiveIntensity: 0.25 }), [0, 0.47, 0]).rotation.x = Math.PI / 2;
    this.add(this.look);
    this.look.position.y = 0.64;
    kit.part(this.look, new SphereGeometry(0.17, 40, 28), shell);
    kit.part(this.look, new SphereGeometry(0.13, 32, 20), dark, [0, 0.0, 0.095], [1, 0.78, 0.5]);
    this.eyes = kit.skin(MODEL, { emissive: MODEL, emissiveIntensity: 2.2, roughness: 0.2 });
    for (const side of [-1, 1]) kit.capsule(this.look, 0.016, 0.03, this.eyes, [side * 0.045, 0.012, 0.155]);
    this.ring = new Group();
    this.ring.position.y = 0.88;
    this.halo = kit.skin(MODEL, { emissive: MODEL, emissiveIntensity: 1.4, roughness: 0.2 });
    kit.part(this.ring, new TorusGeometry(0.13, 0.009, 8, 48), this.halo).rotation.x = Math.PI / 2;
    this.add(this.ring);
    this.aura = kit.glow(MODEL, 0.9, 0.35);
    this.aura.position.y = 0.66;
    this.add(this.aura);
  }

  /**
   * `think` lifts its eyes and quickens the ring; `speak` makes its eyes flicker; `dim` turns it down while the check
   * reads the record, which it never reads from the model.
   */
  draw(clock: number, think: number, speak: number, dim: number, shown: number) {
    const lit = (1 - dim * 0.8) * shown;
    this.look.rotation.x = -0.22 * think + Math.sin(clock * 0.9) * 0.03;
    this.look.rotation.y = Math.sin(clock * 0.5) * 0.12 * (1 - think);
    this.eyes.emissiveIntensity = (2.2 + speak * Math.abs(Math.sin(clock * 14)) * 2.2) * lit;
    this.ring.rotation.y = clock * (0.6 + think * 3);
    this.ring.position.y = 0.88 + Math.sin(clock * 1.3) * 0.015;
    this.halo.emissiveIntensity = (1.2 + think * 1.8) * lit;
    this.aura.material.opacity = (0.22 + think * 0.25) * lit;
  }
}
