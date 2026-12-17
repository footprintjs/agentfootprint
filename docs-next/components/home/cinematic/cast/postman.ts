/**
 * The framework, as a postman: a painted-resin figurine, sculpted smooth and finished in lacquer. A peaked cap with
 * red piping and a brass badge, a postal-blue tunic with brass buttons and a leather belt, piped trousers, polished
 * shoes with a heel, braided shoulder boards, a tan satchel on a cross strap, and a small red notebook in his left hand.
 * A painted face that reads from across the room: eyes with whites, brows, a moustache, a little colour in the cheeks.
 * He carries each message as a parcel in his right hand (parcel.ts places it at `carry()`). Standing, his weight rests
 * on one leg and he breathes.
 *
 * He is a jointed figure: every limb hangs from its joint and turns there, so one pose (`PostmanPose`) puts him
 * anywhere between standing, walking, handing over, saluting and jumping. He faces +z at turn 0.
 */
import { CatmullRomCurve3, CylinderGeometry, Group, LatheGeometry, Quaternion, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3, type BufferGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Materials } from '../look/materials';
import { clamp, hash } from '../motion/math';
import { drawn } from '../look/paper';

/** His height is about one unit at scale 1; the set stands him a little taller. */
export const POSTMAN_SIZE = 1.12;
const HIP = 0.47;
const THIGH = 0.215;
const SHIN = 0.2;
const UPPER = 0.18;
const FORE = 0.165;
const SHOULDER = 0.27;

export interface PostmanPose {
  readonly x: number;
  readonly z: number;
  /** Which way he faces, round the up axis. */
  readonly turn: number;
  /** How high off the table: a jump. */
  readonly lift: number;
  /** Where his stride is (radians, one turn a pair of steps), and how much he is walking (0 to 1). */
  readonly phase: number;
  readonly moving: number;
  /** Holding a parcel in his right hand (0 to 1), and reaching it out to hand it over (0 to 1). */
  readonly carry: number;
  readonly reach: number;
  /** His right hand at his cap's peak. */
  readonly salute: number;
  /** Knees drawn up in a jump. */
  readonly tuck: number;
  /** A glance down at his notebook, as a line is written. */
  readonly note: number;
  /** Where his breath is (radians): a slow rise of the chest while he stands. */
  readonly breath?: number;
}

export const REST: PostmanPose = { x: 0, z: 0, turn: 0, lift: 0, phase: 0, moving: 0, carry: 0, reach: 0, salute: 0, tuck: 0, note: 0 };

/** A smooth tapered limb hanging down from its joint: `r0` at the joint, `r1` at the far end, rounded both ends. */
function limbGeometry(length: number, r0: number, r1: number): BufferGeometry {
  const points: Vector2[] = [];
  for (let i = 0; i <= 5; i++) {
    const a = (i / 5) * (Math.PI / 2);
    points.push(new Vector2(r1 * Math.sin(a), -length - r1 * Math.cos(a)));
  }
  for (let i = 0; i <= 5; i++) {
    const a = Math.PI / 2 - (i / 5) * (Math.PI / 2);
    points.push(new Vector2(r0 * Math.sin(a), r0 * Math.cos(a) * 0.6));
  }
  return new LatheGeometry(points, 24);
}

/** A lathe from `[radius, height]` pairs, bottom to top. */
const turned = (profile: readonly (readonly [number, number])[], segments = 48) =>
  new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), segments);

/** Shapes the turned tunic like cloth over a body: the chest a little full, the small of the back drawn in. */
function sculpt(geometry: BufferGeometry) {
  const at = geometry.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const [y, z] = [at.getY(i), at.getZ(i)];
    const chest = Math.exp(-(((y - 0.19) / 0.07) ** 2));
    const small = Math.exp(-(((y - 0.06) / 0.06) ** 2));
    at.setZ(i, z * (z > 0 ? 1 + 0.12 * chest : 1 - 0.1 * small));
  }
  geometry.computeVertexNormals();
}

/** The faint brush-and-lacquer texture of painted resin: fine mottling that breaks up the shine. */
function lacquer() {
  return drawn(256, 256, (pen, w, h) => {
    pen.fillStyle = '#9a9a9a';
    pen.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const g = 120 + Math.round(hash(i * 2.3) * 70);
      pen.fillStyle = `rgba(${g},${g},${g},0.18)`;
      pen.beginPath();
      pen.arc(hash(i * 5.1) * w, hash(i * 7.9) * h, 2 + hash(i * 1.7) * 9, 0, Math.PI * 2);
      pen.fill();
    }
  });
}

type Way = readonly [number, number, number];
const DOWN = new Vector3(0, -1, 0);
const at = new Vector3();
const local = new Quaternion();

/** The weighted mean of each limb segment's direction: `[weight, upper arm's way, forearm's way]`. */
function blend(ways: readonly (readonly [number, Way, Way])[]): [Vector3, Vector3] {
  const [upper, fore] = [new Vector3(), new Vector3()];
  for (const [weight, a, b] of ways) {
    if (weight <= 0) continue;
    upper.add(at.set(...a).normalize().multiplyScalar(weight));
    fore.add(at.set(...b).normalize().multiplyScalar(weight));
  }
  return [upper.normalize(), fore.normalize()];
}

/** Turns an arm so its upper arm hangs along `upper` and its forearm along `fore`, both in the torso's space. */
function aim(arm: Arm, upper: Vector3, fore: Vector3) {
  arm.shoulder.quaternion.setFromUnitVectors(DOWN, upper);
  local.copy(arm.shoulder.quaternion).invert();
  arm.elbow.quaternion.setFromUnitVectors(DOWN, fore.clone().applyQuaternion(local));
}

interface Arm {
  readonly shoulder: Group;
  readonly elbow: Group;
  readonly hand: Group;
}
interface Leg {
  readonly hip: Group;
  readonly knee: Group;
  readonly ankle: Group;
}

export class Postman extends Group {
  private readonly hips = new Group();
  private readonly torso = new Group();
  private readonly head = new Group();
  private readonly arms: [Arm, Arm];
  private readonly legs: [Leg, Leg];
  private readonly book = new Group();
  private readonly hold = new Group();

  constructor(kit: Materials) {
    super();
    this.scale.setScalar(POSTMAN_SIZE);
    const grain = kit.keep(lacquer());
    const paint = (color: string, o: Parameters<Materials['skin']>[1] = {}) => kit.skin(color, { roughness: 0.46, roughnessMap: grain, clearcoat: 0.55, clearcoatRoughness: 0.32, ...o });
    const blue = paint('#27477f', { sheen: 0.35, sheenColor: '#7f9ad6', sheenRoughness: 0.6 });
    const blueDeep = paint('#1f3866');
    const trousers = paint('#1d2230', { clearcoat: 0.35 });
    const red = paint('#a9232c', { clearcoat: 0.7 });
    const brass = kit.skin('#d9b064', { metalness: 1, roughness: 0.22, envMapIntensity: 4 });
    const skin = paint('#e7b48f', { roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.5, sheen: 0.5, sheenColor: '#ffd3b5' });
    const hair = paint('#4a2e1c', { roughness: 0.55 });
    const leather = paint('#8f5a2b', { clearcoat: 0.6, clearcoatRoughness: 0.28 });
    const leatherDark = paint('#6e421d', { clearcoat: 0.6 });
    const shoe = kit.skin('#0f1013', { roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 });
    const eye = kit.skin('#17120f', { roughness: 0.12, clearcoat: 1 });
    const shirt = paint('#dbe6f2', { roughness: 0.6, clearcoat: 0.15 });

    this.add(this.hips);
    this.hips.add(this.torso);

    /* the legs: thigh, shin and a polished shoe, red piping down the outside seam */
    const thigh = kit.keep(limbGeometry(THIGH, 0.052, 0.042));
    const shin = kit.keep(limbGeometry(SHIN, 0.042, 0.032));
    const piping = kit.keep(new CylinderGeometry(0.004, 0.004, THIGH + SHIN - 0.02, 6));
    const shoeShape = kit.keep(new SphereGeometry(0.05, 24, 16));
    const heel = kit.keep(new RoundedBoxGeometry(0.046, 0.016, 0.034, 2, 0.005));
    this.legs = ([-1, 1] as const).map((side) => {
      const hip = new Group();
      hip.position.set(side * 0.058, 0, 0);
      this.hips.add(hip);
      kit.part(hip, thigh, trousers);
      const knee = new Group();
      knee.position.y = -THIGH;
      hip.add(knee);
      kit.part(knee, shin, trousers);
      kit.part(knee, piping, red, [side * 0.039, -SHIN / 2 + 0.03, 0]).scale.y = 0.55;
      kit.part(hip, piping, red, [side * 0.047, -THIGH / 2, 0]).scale.y = 0.48;
      const ankle = new Group();
      ankle.position.y = -SHIN;
      knee.add(ankle);
      kit.part(ankle, shoeShape, shoe, [0, -0.028, 0.032], [0.85, 0.55, 1.6]);
      kit.part(ankle, shoeShape, shoe, [0, -0.045, 0.03], [0.9, 0.18, 1.62]);
      kit.part(ankle, heel, shoe, [0, -0.05, -0.022]);
      return { hip, knee, ankle };
    }) as [Leg, Leg];

    /* the tunic: a smooth flared jacket over the hips, a belt, brass buttons, a stand collar with red tabs */
    const tunic = turned([[0.0, -0.085], [0.122, -0.085], [0.124, -0.06], [0.112, 0.0], [0.103, 0.05], [0.108, 0.1], [0.12, 0.17], [0.128, 0.225], [0.122, 0.262], [0.1, 0.285], [0.06, 0.3], [0, 0.305]]);
    sculpt(tunic);
    kit.part(this.torso, tunic, blue, [0, 0, 0], [1, 1, 0.74]);
    kit.part(this.torso, kit.keep(new TorusGeometry(0.1, 0.011, 10, 48)), leather, [0, 0.048, 0], [1, 1, 0.76]).rotation.x = Math.PI / 2;
    kit.part(this.torso, kit.keep(new RoundedBoxGeometry(0.03, 0.026, 0.012, 2, 0.004)), brass, [0, 0.048, 0.081]);
    const button = kit.keep(new SphereGeometry(0.009, 12, 8));
    for (const y of [0.1, 0.15, 0.2, 0.245]) kit.part(this.torso, button, brass, [0, y, 0.083 + (y - 0.1) * 0.06], [1, 1, 0.6]);
    /* the placket, a deeper blue, and the pocket flaps */
    kit.part(this.torso, kit.keep(new RoundedBoxGeometry(0.03, 0.2, 0.006, 2, 0.003)), blueDeep, [0, 0.175, 0.079]);
    for (const side of [-1, 1]) {
      const flap = kit.part(this.torso, kit.keep(new RoundedBoxGeometry(0.05, 0.018, 0.008, 2, 0.004)), blueDeep, [side * 0.055, 0.21, 0.08]);
      flap.rotation.y = side * 0.35;
      kit.part(this.torso, button, brass, [side * 0.055, 0.205, 0.086], [0.6, 0.6, 0.4]);
    }
    kit.part(this.torso, kit.keep(new CylinderGeometry(0.046, 0.058, 0.04, 28)), blue, [0, 0.31, 0]);
    kit.part(this.torso, kit.keep(new TorusGeometry(0.046, 0.006, 8, 28)), shirt, [0, 0.33, 0.002]).rotation.x = Math.PI / 2;
    for (const side of [-1, 1]) kit.part(this.torso, kit.keep(new RoundedBoxGeometry(0.022, 0.018, 0.006, 2, 0.003)), red, [side * 0.03, 0.312, 0.042]).rotation.y = side * 0.6;

    /* the satchel on his left hip (+x: he faces +z), its strap over his right shoulder */
    const bag = new Group();
    bag.position.set(0.142, -0.035, 0.03);
    bag.rotation.set(0, 0.2, -0.05);
    this.torso.add(bag);
    kit.part(bag, kit.keep(new RoundedBoxGeometry(0.055, 0.15, 0.19, 3, 0.02)), leather);
    const flap = kit.part(bag, kit.keep(new RoundedBoxGeometry(0.062, 0.085, 0.196, 3, 0.018)), leatherDark, [0.005, 0.036, 0]);
    flap.castShadow = false;
    kit.part(bag, kit.keep(new TorusGeometry(0.011, 0.003, 6, 16)), brass, [0.037, 0.0, 0]).rotation.y = Math.PI / 2;
    const strap = [[0.105, 0.29, -0.01], [0.08, 0.275, 0.07], [0.01, 0.2, 0.098], [-0.08, 0.1, 0.095], [-0.13, 0.04, 0.06]].map(([x, y, z]) => new Vector3(-x!, y, z));
    const back = [[0.105, 0.29, -0.01], [0.06, 0.25, -0.088], [-0.06, 0.13, -0.09], [-0.13, 0.04, -0.03]].map(([x, y, z]) => new Vector3(-x!, y, z));
    for (const path of [strap, back]) kit.part(this.torso, kit.keep(new TubeGeometry(new CatmullRomCurve3(path), 32, 0.008, 6)), leather);

    /* the arms: shoulder, upper arm, forearm, a cuff with a red edge, a hand */
    const upper = kit.keep(limbGeometry(UPPER, 0.037, 0.031));
    const fore = kit.keep(limbGeometry(FORE, 0.031, 0.026));
    const cap = kit.keep(new SphereGeometry(0.04, 20, 14));
    const cuff = kit.keep(new TorusGeometry(0.027, 0.007, 8, 20));
    const palm = kit.keep(new SphereGeometry(0.027, 18, 12));
    const thumb = kit.keep(new SphereGeometry(0.011, 10, 8));
    const board = kit.keep(new RoundedBoxGeometry(0.07, 0.009, 0.05, 2, 0.004));
    const braid = kit.keep(new CylinderGeometry(0.0035, 0.0035, 0.05, 6));
    this.arms = ([-1, 1] as const).map((side) => {
      kit.part(this.torso, cap, blue, [side * 0.118, SHOULDER - 0.016, 0], [1, 0.8, 0.85]);
      /* a shoulder board, its outer edge braided in brass, a button at its inner end */
      const shoulderBoard = kit.part(this.torso, board, blueDeep, [side * 0.1, SHOULDER + 0.014, 0]);
      shoulderBoard.rotation.z = side * -0.32;
      const edge = kit.part(this.torso, braid, brass, [side * 0.133, SHOULDER + 0.004, 0]);
      edge.rotation.set(Math.PI / 2, 0, side * -0.32);
      kit.part(this.torso, button, brass, [side * 0.075, SHOULDER + 0.025, 0], [0.7, 0.5, 0.7]);
      const shoulder = new Group();
      shoulder.position.set(side * 0.135, SHOULDER - 0.02, 0);
      this.torso.add(shoulder);
      kit.part(shoulder, upper, blue);
      const elbow = new Group();
      elbow.position.y = -UPPER;
      shoulder.add(elbow);
      kit.part(elbow, fore, blue);
      kit.part(elbow, cuff, red, [0, -FORE + 0.012, 0]).rotation.x = Math.PI / 2;
      const hand = new Group();
      hand.position.y = -FORE - 0.03;
      elbow.add(hand);
      kit.part(hand, palm, skin, [0, 0, 0], [0.8, 1.05, 0.95]);
      kit.part(hand, thumb, skin, [-side * 0.016, 0.006, 0.014]);
      return { shoulder, elbow, hand };
    }) as [Arm, Arm];

    /* the head: a calm face painted on, a neat moustache, hair under the cap */
    const white = kit.keep(new SphereGeometry(0.011, 16, 12));
    const whiteOfEye = paint('#f6f1e8', { roughness: 0.3, clearcoat: 0.8 });
    kit.part(this.torso, kit.keep(new CylinderGeometry(0.03, 0.034, 0.04, 16)), skin, [0, 0.33, 0.004]);
    this.head.position.set(0, 0.4, 0.01);
    this.torso.add(this.head);
    kit.part(this.head, kit.keep(new SphereGeometry(0.074, 40, 30)), skin, [0, 0, 0], [0.93, 1.06, 0.98]);
    kit.part(this.head, kit.keep(new SphereGeometry(0.05, 24, 16)), skin, [0, -0.038, 0.012], [1.0, 0.7, 0.95]);
    for (const side of [-1, 1]) {
      kit.part(this.head, kit.keep(new SphereGeometry(0.016, 12, 10)), skin, [side * 0.069, -0.004, -0.004], [0.45, 1, 0.75]);
      kit.part(this.head, white, whiteOfEye, [side * 0.026, 0.006, 0.063], [1.35, 1.05, 0.55]).castShadow = false;
      kit.part(this.head, kit.keep(new SphereGeometry(0.0085, 14, 10)), eye, [side * 0.025, 0.005, 0.067], [0.95, 1.1, 0.6]);
      kit.part(this.head, kit.keep(new SphereGeometry(0.0026, 8, 6)), kit.skin('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.5, roughness: 0.1 }), [side * 0.026 + 0.003, 0.009, 0.072]);
      /* an upper lid, a line of paint over each eye */
      const lid = kit.part(this.head, kit.keep(new TorusGeometry(0.0105, 0.0016, 6, 16, Math.PI * 0.8)), hair, [side * 0.026, 0.007, 0.066]);
      lid.rotation.set(-0.25, 0, Math.PI * 0.1);
      const brow = kit.part(this.head, kit.keep(new CylinderGeometry(0.0035, 0.0035, 0.022, 6)), hair, [side * 0.027, 0.024, 0.066]);
      brow.rotation.z = Math.PI / 2 - side * 0.16;
      const tash = kit.part(this.head, kit.keep(new SphereGeometry(0.012, 12, 8)), hair, [side * 0.012, -0.026, 0.068], [1.4, 0.55, 0.6]);
      tash.rotation.z = side * -0.35;
      kit.part(this.head, kit.keep(new SphereGeometry(0.012, 12, 8)), paint('#e9927f', { transparent: true, opacity: 0.4 }), [side * 0.042, -0.016, 0.058], [1, 0.7, 0.35]).castShadow = false;
    }
    kit.part(this.head, kit.keep(new SphereGeometry(0.0115, 12, 10)), skin, [0, -0.006, 0.073], [0.85, 1, 1.1]);
    const smile = kit.part(this.head, kit.keep(new TorusGeometry(0.014, 0.0024, 6, 16, Math.PI * 0.75)), paint('#8e4340'), [0, -0.036, 0.066]);
    smile.rotation.set(-0.3, 0, Math.PI + Math.PI * 0.125);
    kit.part(this.head, kit.keep(new SphereGeometry(0.077, 30, 16, Math.PI * 0.85, Math.PI * 1.3, Math.PI * 0.25, Math.PI * 0.38)), hair, [0, 0.002, -0.004], [0.95, 1.04, 1.0]);

    /* the peaked cap, tipped a little forward */
    const capRig = new Group();
    capRig.position.set(0, 0.046, -0.002);
    capRig.rotation.x = 0.08;
    this.head.add(capRig);
    const capCloth = paint('#1b2a50', { clearcoat: 0.45 });
    kit.part(capRig, turned([[0.074, -0.004], [0.077, 0.02], [0.086, 0.029], [0.093, 0.039], [0.092, 0.047], [0.08, 0.053], [0.0, 0.055]], 48), capCloth);
    kit.part(capRig, kit.keep(new CylinderGeometry(0.0775, 0.0745, 0.026, 48, 1, true)), kit.skin('#111522', { roughness: 0.35, clearcoat: 0.8 }), [0, 0.008, 0]);
    kit.part(capRig, kit.keep(new TorusGeometry(0.0775, 0.0024, 6, 48)), red, [0, 0.021, 0]).rotation.x = Math.PI / 2;
    const badge = kit.part(capRig, kit.keep(new CylinderGeometry(0.012, 0.012, 0.004, 20)), brass, [0, 0.012, 0.077]);
    badge.rotation.x = Math.PI / 2;
    const peak = kit.part(capRig, kit.keep(new SphereGeometry(0.08, 32, 8, -Math.PI / 2, Math.PI, Math.PI / 2 - 0.12, 0.18)), kit.skin('#0b0c10', { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, side: 2 }), [0, -0.0, 0.012], [1, 1, 1.05]);
    peak.rotation.x = -0.05;

    /* the notebook in his left hand: red covers, open on cream pages, a pencil along the spine */
    this.book.position.set(-0.005, -0.012, 0.03);
    this.book.rotation.set(-0.9, -0.3, 0);
    this.arms[1].hand.add(this.book);
    const cover = paint('#8a1f25', { clearcoat: 0.6 });
    const page = paint('#f3ead2', { roughness: 0.85, clearcoat: 0 });
    for (const side of [-1, 1]) {
      const leaf = new Group();
      leaf.rotation.y = side * -0.25;
      this.book.add(leaf);
      kit.part(leaf, kit.keep(new RoundedBoxGeometry(0.05, 0.072, 0.005, 2, 0.002)), cover, [side * 0.026, 0, -0.002]);
      kit.part(leaf, kit.keep(new RoundedBoxGeometry(0.045, 0.066, 0.004, 1, 0.0015)), page, [side * 0.025, 0, 0.002]);
    }
    kit.part(this.book, kit.keep(new CylinderGeometry(0.0028, 0.0028, 0.07, 6)), paint('#f0b323'), [0.006, 0, 0.008]).rotation.z = 0.2;

    /* where a parcel rides: in front of his right hand */
    this.hold.position.set(0.01, -0.035, 0.06);
    this.arms[0].hand.add(this.hold);
  }

  pose(o: PostmanPose) {
    const [right, left] = this.arms;
    const walk = o.moving;
    const stride = Math.sin(o.phase);
    this.position.set(o.x, o.lift, o.z);
    this.rotation.y = o.turn;
    /* standing, his weight rests on his left leg: the hips tip a little, the shoulders answer, the head tilts back */
    const rest = (1 - walk) * (1 - o.tuck) * (1 - o.salute);
    const breath = Math.sin(o.breath ?? 0) * rest;
    this.hips.position.y = HIP - 0.012 * walk * Math.cos(2 * o.phase) - 0.03 * o.tuck - 0.004 * rest;
    this.hips.rotation.set(0, 0.08 * walk * stride, 0.035 * rest);
    this.torso.rotation.set(0.05 * walk + 0.12 * o.reach + 0.06 * o.note - 0.05 * o.tuck - 0.01 * breath, -0.14 * walk * stride, -0.055 * rest);
    this.torso.scale.set(1 + 0.006 * breath, 1 + 0.006 * breath, 1 + 0.012 * breath);
    this.head.rotation.set(0.32 * o.note - 0.05 * o.salute, 0.1 * walk * stride - 0.2 * o.note, 0.04 * rest);

    /* the legs: each swings from the hip, its knee bending as it comes through; drawn up in a jump */
    this.legs.forEach((leg, i) => {
      const phase = o.phase + (i ? Math.PI : 0);
      const swing = 0.42 * Math.sin(phase) * walk;
      /* standing, the free (right) knee is a little bent */
      const bend = (0.06 + 0.8 * Math.max(0, Math.cos(phase)) ** 1.6) * walk + 0.04 * (1 - walk) + (i === 0 ? 0.14 * rest : 0);
      leg.hip.rotation.x = -swing - 0.9 * o.tuck;
      leg.knee.rotation.x = bend + 1.3 * o.tuck;
      leg.ankle.rotation.x = swing - bend * 0.55 - 0.35 * o.tuck;
    });

    /* the arms: each segment aimed along a direction in the torso's space, blended between what he is doing */
    const swing = 0.35 * walk * Math.sin(o.phase + Math.PI);
    const holding = clamp(o.carry) * (1 - o.salute);
    const [rightUpper, rightFore] = blend([
      [1 - holding - o.salute, [-0.12, -1, swing], [-0.06, -1, 0.15 + swing]],
      [holding * (1 - o.reach), [-0.16, -1, 0.22], [0.08, -0.3, 1]],
      [holding * o.reach, [-0.08, -0.4, 1], [0, -0.12, 1]],
      [o.salute, [-0.6, 0.55, 0.58], [0.85, 0.5, -0.05]],
    ]);
    const [leftUpper, leftFore] = blend([
      [1 - o.tuck, [0.14, -1, 0.28 - 0.5 * swing], [-0.3, 0.3 + 0.35 * o.note, 1]],
      [o.tuck, [0.8, -0.3, 0.2], [0.5, 0.3, 0.6]],
    ]);
    aim(right, rightUpper, rightFore);
    aim(left, leftUpper, leftFore);
    this.updateMatrixWorld(true);
  }

  /** Where the parcel in his right hand sits, in the world. */
  carry(): Vector3 {
    return this.hold.getWorldPosition(new Vector3());
  }

  /** Just over his cap, in the world: where the lines he writes rise from. */
  crown(): Vector3 {
    return this.head.localToWorld(new Vector3(0, 0.12, 0));
  }

}
