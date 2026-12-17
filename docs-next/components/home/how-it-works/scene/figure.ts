/**
 * Ported from the vizfootprint site's journey modules (src/home/journey/figure.ts): a figure on two legs, the person or
 * the agent. Hands and feet are put where they belong, and the joints follow. Added here: `you`, this page's own person,
 * built on the same bones but not the same look — taller, in a long coat and scarf, with glasses and hair in a bun.
 */
import { CapsuleGeometry, CylinderGeometry, Group, Mesh, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry, type Material } from 'three';
import { INK, SoftBox, YELLOW, clamp, lerp, paint } from './kit';

export type Side = 0 | 1;
export interface Pose {
  /** The ground under the hips. */
  readonly at: Vector3;
  /** Which way it faces: 0 is to the front, a quarter turn is to the right. */
  readonly turn: number;
  /** How far through a step, and how long the step is. 0 long stands still. */
  readonly step: number;
  readonly stride: number;
  /** 0 on the ground, 1 in the air. */
  readonly air: number;
  /** Knees bent, 0 to 1. */
  readonly crouch: number;
  readonly sit: number;
  /** Leans forwards and sideways. */
  readonly lean: number;
  readonly tilt: number;
  /** Turns the head: left and right, up and down. */
  readonly look: readonly [number, number];
  /** Where each hand reaches, in the world, and how much. Left is the figure's own. */
  readonly hands: readonly [Reach | null, Reach | null];
  readonly clock: number;
  readonly size: number;
}
export interface Reach { readonly to: Vector3; readonly much: number }

const UP = new Vector3(0, 1, 0);
const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const THIGH = 0.38;
const ARM = 0.33;

class Limb {
  private readonly upper: Mesh;
  private readonly lower: Mesh;
  constructor(parent: Group, private readonly long: number, thick: number, material: Material, lower = material) {
    const bone = (m: Material) => {
      const mesh = new Mesh(new CapsuleGeometry(thick, long, 5, 12), m);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    this.upper = bone(material);
    this.lower = bone(lower);
  }
  /** Bends from a joint to a target. Returns where the end really is, which is nearer when the target is too far. */
  reach(from: Vector3, to: Vector3, pole: Vector3): Vector3 {
    const { long } = this;
    const way = a.subVectors(to, from);
    const far = clamp(way.length(), 0.05, long * 1.995);
    way.normalize();
    const end = c.copy(from).addScaledVector(way, far);
    const bend = b.copy(pole).addScaledVector(way, -pole.dot(way)).normalize();
    const joint = new Vector3().copy(from).addScaledVector(way, far / 2).addScaledVector(bend, Math.sqrt(Math.max(0, long * long - (far * far) / 4)));
    const tip = end.clone();
    for (const [mesh, p, q] of [[this.upper, from, joint], [this.lower, joint, tip]] as const) {
      mesh.position.lerpVectors(p, q, 0.5);
      mesh.quaternion.setFromUnitVectors(UP, a.subVectors(q, p).normalize());
    }
    return tip;
  }
}

export class Figure extends Group {
  private readonly body = new Group();
  private readonly head = new Group();
  private readonly legs: readonly Limb[];
  private readonly arms: readonly Limb[];
  private readonly shoes: readonly Mesh[];
  private readonly palms: readonly Mesh[];
  private readonly eyes: readonly Mesh[];

  constructor(private readonly kind: 'person' | 'agent' | 'you') {
    super();
    if (kind === 'you') {
      this.legs = [0, 1].map(() => new Limb(this, THIGH, 0.095, paint('#d8c7a3', { roughness: 0.9 })));
      [this.eyes, this.arms, this.palms, this.shoes] = this.you();
      return;
    }
    const person = kind === 'person';
    const top = paint(person ? '#ff4f7b' : '#ffffff', { roughness: person ? 0.85 : 0.35 });
    const skin = paint(person ? '#b8734a' : '#ffffff', { roughness: 0.6 });
    const limb = paint(person ? '#2b2836' : '#8a70f5');
    const add = (to: Group, shape: BufferGeometry, m: Material, x = 0, y = 0, z = 0) => {
      const mesh = new Mesh(shape, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      to.add(mesh);
      return mesh;
    };
    this.add(this.body);
    this.body.add(this.head);
    const trunk = add(this.body, new CapsuleGeometry(0.225, 0.3, 8, 20), top, 0, 0.3, 0);
    trunk.scale.set(1.08, 1, 0.86);
    this.head.position.y = 0.72;

    if (person) {
      const hair = paint('#1d1620', { roughness: 0.95 });
      add(this.body, new TorusGeometry(0.16, 0.07, 10, 20), top, 0, 0.6, -0.02).rotation.x = Math.PI / 2;
      add(this.head, new SphereGeometry(0.27, 28, 22), skin, 0, 0.16, 0);
      add(this.head, new SphereGeometry(0.295, 28, 22, 0, Math.PI * 2, 0, Math.PI * 0.5), hair, 0, 0.19, -0.035).rotation.x = -0.42;
      for (const [x, y, z, r] of [[0, 0.5, -0.12, 0.15], [0.2, 0.36, -0.12, 0.13], [-0.2, 0.36, -0.12, 0.13], [0, 0.22, -0.24, 0.16]] as const) add(this.head, new SphereGeometry(r, 16, 12), hair, x, y, z);
      const smile = add(this.head, new TorusGeometry(0.07, 0.014, 6, 14, Math.PI), paint('#5b2b1d'), 0, 0.09, 0.253);
      smile.rotation.z = Math.PI;
      this.eyes = [-0.095, 0.095].map((x) => add(this.head, new SphereGeometry(0.032, 12, 10), paint(INK), x, 0.18, 0.245));
    } else {
      const shell = new SoftBox(skin, 0.2).size(0.66, 0.52, 0.5);
      shell.position.y = 0.17;
      const visor = new SoftBox(paint(INK, { roughness: 0.2 }), 0.13).size(0.5, 0.3, 0.1);
      visor.position.set(0, 0.17, 0.225);
      this.head.add(shell, visor);
      const glow = paint(YELLOW, { emissive: YELLOW, emissiveIntensity: 0.9 });
      this.eyes = [-0.11, 0.11].map((x) => add(this.head, new CapsuleGeometry(0.035, 0.05, 6, 10), glow, x, 0.18, 0.275));
      add(this.head, new CapsuleGeometry(0.018, 0.14, 4, 8), limb, 0, 0.5, 0);
      add(this.head, new SphereGeometry(0.065, 16, 12), glow, 0, 0.62, 0);
      for (const x of [-0.35, 0.35]) add(this.head, new SphereGeometry(0.08, 14, 10), limb, x, 0.17, 0);
      add(this.body, new SphereGeometry(0.06, 14, 10), glow, 0, 0.4, 0.17);
    }
    this.legs = [0, 1].map(() => new Limb(this, THIGH, person ? 0.1 : 0.08, limb));
    this.arms = [0, 1].map(() => new Limb(this.body, ARM, person ? 0.085 : 0.068, person ? top : limb));
    this.palms = [0, 1].map(() => add(this.body, new SphereGeometry(person ? 0.085 : 0.09, 14, 12), skin));
    this.shoes = [0, 1].map(() => {
      const shoe = new SoftBox(paint(person ? '#fff7e2' : '#ffffff'), 0.08).size(0.19, 0.15, 0.34);
      this.add(shoe);
      return shoe;
    });
  }

  /** This page's person: a long navy coat with a pink scarf (the colour of a person's lines), glasses, auburn hair in a bun. */
  private you(): [Mesh[], Limb[], Mesh[], Mesh[]] {
    const coat = paint('#34407a', { roughness: 0.88 });
    const scarf = paint('#ff4f7b', { roughness: 0.9 });
    const skin = paint('#e3a982', { roughness: 0.6 });
    const hair = paint('#8a3b1f', { roughness: 0.95 });
    const frame = paint(INK, { roughness: 0.3 });
    const add = (to: Group, shape: BufferGeometry, m: Material, x = 0, y = 0, z = 0) => {
      const mesh = new Mesh(shape, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      to.add(mesh);
      return mesh;
    };
    this.add(this.body);
    this.body.add(this.head);
    const trunk = add(this.body, new CapsuleGeometry(0.21, 0.4, 8, 20), coat, 0, 0.32, 0);
    trunk.scale.set(1, 1, 0.82);
    // the coat's skirt, wider at the hem
    add(this.body, new CylinderGeometry(0.2, 0.29, 0.36, 24, 1, true), coat, 0, -0.04, 0).scale.z = 0.84;
    add(this.body, new TorusGeometry(0.15, 0.075, 10, 22), scarf, 0, 0.62, 0).rotation.x = Math.PI / 2;
    add(this.body, new CapsuleGeometry(0.045, 0.2, 4, 8), scarf, 0.08, 0.42, 0.17).rotation.z = 0.15;
    this.head.position.y = 0.8;
    add(this.head, new SphereGeometry(0.25, 28, 22), skin, 0, 0.16, 0).scale.set(0.94, 1.06, 0.96);
    add(this.head, new SphereGeometry(0.27, 28, 22, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 0.2, -0.04).rotation.x = -0.55;
    add(this.head, new SphereGeometry(0.13, 18, 14), hair, 0, 0.46, -0.12);
    for (const x of [-0.09, 0.09]) {
      const ring = add(this.head, new TorusGeometry(0.058, 0.014, 6, 18), frame, x, 0.18, 0.232);
      ring.scale.y = 0.85;
    }
    add(this.head, new CapsuleGeometry(0.01, 0.05, 3, 6), frame, 0, 0.19, 0.24).rotation.z = Math.PI / 2;
    const mouth = add(this.head, new TorusGeometry(0.05, 0.013, 6, 12, Math.PI), paint('#7a3324'), 0, 0.07, 0.235);
    mouth.rotation.z = Math.PI;
    const eyes = [-0.09, 0.09].map((x) => add(this.head, new SphereGeometry(0.026, 12, 10), paint(INK), x, 0.18, 0.228));
    const arms = [0, 1].map(() => new Limb(this.body, ARM, 0.08, coat));
    const palms = [0, 1].map(() => add(this.body, new SphereGeometry(0.075, 14, 12), skin));
    const shoes = [0, 1].map(() => {
      const shoe = new SoftBox(paint('#5a3a2a'), 0.08).size(0.18, 0.16, 0.33);
      this.add(shoe);
      return shoe;
    });
    return [eyes, arms, palms, shoes];
  }

  pose({ at, turn, step, stride, air, crouch, sit, lean, tilt, look, hands, clock, size }: Pose) {
    const going = clamp(stride / 0.9);
    this.position.copy(at);
    this.rotation.y = turn;
    this.scale.setScalar(size);
    const bob = going * Math.abs(Math.sin(step * Math.PI * 2)) * 0.06 * (1 + stride * 0.6);
    const breath = Math.sin(clock * 2.1 + (this.kind === 'agent' ? 1 : 0)) * 0.008;
    this.body.position.y = lerp(0.79 - crouch * 0.38 + bob + breath, 0.1, sit);
    this.body.rotation.set(lean + going * 0.06 * (1 + stride) + crouch * 0.3, Math.sin(step * Math.PI * 2) * 0.12 * going, tilt);
    this.head.rotation.set(-look[1] - lean * 0.7 - crouch * 0.2, look[0], -tilt * 0.6);
    const blink = (clock + (this.kind === 'agent' ? 1.7 : 0)) % 3.6 < 0.12 ? 0.12 : 1;
    for (const eye of this.eyes) eye.scale.y = blink;

    // Feet. While one carries the weight it stays where it is on the ground, so nothing slides.
    const DUTY = stride > 1.3 ? 0.4 : 0.58;
    for (const side of [0, 1] as const) {
      const x = side ? 0.13 : -0.13;
      const u = (((step + side * 0.5) % 1) + 1) % 1;
      const swing = (u - DUTY) / (1 - DUTY);
      const down = u < DUTY;
      let y = down ? 0 : Math.sin(swing * Math.PI) * 0.2 * (1 + stride * 0.4) * going;
      let z = DUTY * stride * (down ? 0.5 - u / DUTY : swing * swing * (3 - 2 * swing) - 0.5);
      // in the air: one knee up, one leg behind
      y = lerp(y, side ? 0.34 : 0.1, air);
      z = lerp(z, side ? 0.3 : -0.36, air);
      y = lerp(y, -0.34, sit);
      z = lerp(z, 0.42 + Math.sin(clock * 2.4 + side * 2.2) * 0.13, sit);
      const hip = new Vector3(x * 0.85, this.body.position.y + 0.02, 0);
      const ankle = this.legs[side]!.reach(hip, new Vector3(x, y + 0.1, z), new Vector3(0, 0.1, 1));
      const shoe = this.shoes[side]!;
      shoe.position.set(ankle.x, ankle.y - 0.03, ankle.z + 0.06);
      shoe.rotation.x = lerp(down ? 0 : (0.5 - swing) * 0.9 * going, side ? -0.1 : 0.7, air) * (1 - sit);
    }

    this.updateMatrixWorld(true);
    for (const side of [0, 1] as const) {
      const out = side ? 1 : -1;
      const sway = Math.sin((step + (side ? 0 : 0.5)) * Math.PI * 2) * 0.3 * going;
      const rest = new Vector3(out * (0.33 + air * 0.24), lerp(0.02 + going * 0.12, 0.72, air), 0.06 + sway + sit * 0.12);
      const reach = hands[side];
      if (reach) rest.lerp(this.body.worldToLocal(reach.to.clone()), clamp(reach.much));
      const shoulder = new Vector3(out * 0.25, 0.47, 0);
      this.palms[side]!.position.copy(this.arms[side]!.reach(shoulder, rest, new Vector3(out * 0.7, -0.5, -0.7)));
    }
  }
}
