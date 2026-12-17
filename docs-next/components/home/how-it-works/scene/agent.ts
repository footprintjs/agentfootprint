/**
 * The agent, which is the framework: a small figure in a navy cloak with a wand. It is the messenger (it takes each
 * message from where it was made to where it goes) and the observer (at each hand-off it writes the record with its
 * wand). Nobody else writes the record.
 */
import { ConeGeometry, CylinderGeometry, Group, LatheGeometry, OctahedronGeometry, SphereGeometry, TorusGeometry, Vector2, Vector3, type MeshPhysicalMaterial, type Sprite } from 'three';
import { GOLD } from './palette';
import type { Kit } from './kit';

export interface AgentPose {
  readonly x: number;
  readonly z: number;
  /** Which way it faces, around the up axis. */
  readonly turn: number;
  /** 0 standing, 1 mid-stride: it hops as it goes. */
  readonly moving: number;
  /** 0 at rest, 1 at the top of a wand flick. */
  readonly flick: number;
  readonly clock: number;
}

export class AgentFigure extends Group {
  private readonly body = new Group();
  private readonly arm = new Group();
  private readonly tipAt = new Group();
  private readonly star: MeshPhysicalMaterial;
  private readonly spark: Sprite;

  constructor(kit: Kit) {
    super();
    this.add(this.body);
    const cloak = kit.skin('#22305c', { roughness: 0.55, clearcoat: 0.1, sheen: 0.6, sheenColor: '#6f86d6' });
    const gold = kit.skin(GOLD, { metalness: 0.85, roughness: 0.28, clearcoat: 0 });
    const face = kit.skin('#ecdcc6', { roughness: 0.45 });
    const robe = [[0, 0], [0.135, 0], [0.13, 0.03], [0.1, 0.14], [0.065, 0.25], [0, 0.27]].map(([x, y]) => new Vector2(x!, y!));
    kit.part(this.body, new LatheGeometry(robe, 32), cloak);
    kit.part(this.body, new TorusGeometry(0.128, 0.009, 8, 32), gold, [0, 0.012, 0]).rotation.x = Math.PI / 2;
    kit.part(this.body, new SphereGeometry(0.078, 28, 20), face, [0, 0.33, 0]);
    kit.eyes(this.body, [0, 0.335, 0.064], 0.027, 0.011).set(1);
    const hat = kit.part(this.body, new ConeGeometry(0.088, 0.18, 28), cloak, [0, 0.45, -0.012]);
    hat.rotation.x = -0.22;
    kit.part(this.body, new TorusGeometry(0.08, 0.008, 8, 28), gold, [0, 0.385, -0.004]).rotation.x = Math.PI / 2 - 0.1;
    /* the wand arm: a pivot at the shoulder, the wand in the hand, a star at its tip */
    this.arm.position.set(0.085, 0.21, 0.02);
    this.body.add(this.arm);
    kit.capsule(this.arm, 0.022, 0.08, cloak, [0, -0.05, 0.02]);
    const wand = new Group();
    wand.position.set(0, -0.1, 0.05);
    wand.rotation.x = 1.25;
    this.arm.add(wand);
    kit.part(wand, new CylinderGeometry(0.006, 0.008, 0.2, 8), kit.skin('#3a2615', { roughness: 0.5 }), [0, 0.1, 0]);
    this.star = kit.skin(GOLD, { emissive: GOLD, emissiveIntensity: 2.4, roughness: 0.2 });
    kit.part(wand, new OctahedronGeometry(0.02), this.star, [0, 0.21, 0]);
    this.tipAt.position.set(0, 0.21, 0);
    wand.add(this.tipAt);
    this.spark = kit.glow(GOLD, 0.16, 0.8);
    this.tipAt.add(this.spark);
  }

  pose(o: AgentPose) {
    const hop = Math.abs(Math.sin(o.clock * 9)) * 0.05 * o.moving;
    this.position.set(o.x, hop, o.z);
    this.rotation.y = o.turn;
    this.body.rotation.z = Math.sin(o.clock * 9) * 0.06 * o.moving;
    this.body.scale.y = 1 + Math.sin(o.clock * 1.8) * 0.012;
    this.arm.rotation.x = -0.35 - o.flick * 1.5 + Math.sin(o.clock * 1.4) * 0.05;
    this.arm.rotation.z = 0.25 + o.flick * 0.35;
    this.star.emissiveIntensity = 2.2 + o.flick * 4;
    this.spark.scale.setScalar(0.14 + o.flick * 0.22);
  }

  /** Where the wand's star is, in the world: where every spark on the record starts. */
  tip(): Vector3 {
    return this.tipAt.getWorldPosition(new Vector3());
  }

  /** Where it holds what it carries, in the world. */
  hands(): Vector3 {
    return this.localToWorld(new Vector3(-0.02, 0.2, 0.16));
  }
}
