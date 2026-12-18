/**
 * The check, as a small flowchart fairy: a glowing figure in a light dress, her wings drawn as node diagrams (rounded
 * boxes joined by elbowed lines, one diamond), and a wand with a lit tip. She only reads the record; she carries
 * nothing and never speaks to the model. Her origin is at her waist; she faces +z and is about 0.45 units tall. By
 * night her light is added to the dark room; by day (`setDay`) it is laid on in deeper colours, so she reads on a
 * bright page.
 */
import { AdditiveBlending, type Blending, CapsuleGeometry, CylinderGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshBasicMaterial, type MeshPhysicalMaterial, NormalBlending, PlaneGeometry, Quaternion, SphereGeometry, Vector2, Vector3, type Material } from 'three';
import type { Materials } from '../look/materials';
import { drawn } from '../look/paper';

type Node = readonly [x: number, y: number, w: number, h: number, kind: 'box' | 'diamond'];

/** One wing as a node diagram in light. Coordinates are fractions of the canvas, the root at the left edge. */
function wing(nodes: readonly Node[], edges: readonly (readonly [number, number])[], tint: string) {
  return drawn(1024, 768, (pen, w, h) => {
    const mid = (i: number) => {
      const [x, y, bw, bh] = nodes[i]!;
      return [x * w + (bw * w) / 2, y * h + (bh * h) / 2] as const;
    };
    pen.beginPath();
    pen.moveTo(0.02 * w, 0.62 * h);
    pen.bezierCurveTo(0.15 * w, 0.05 * h, 0.75 * w, -0.05 * h, 0.97 * w, 0.18 * h);
    pen.bezierCurveTo(1.0 * w, 0.5 * h, 0.6 * w, 0.95 * h, 0.02 * w, 0.7 * h);
    pen.closePath();
    const membrane = pen.createLinearGradient(0, 0, w, 0);
    membrane.addColorStop(0, 'rgba(160,230,255,0.22)');
    membrane.addColorStop(1, 'rgba(160,230,255,0.04)');
    pen.fillStyle = membrane;
    pen.fill();
    const glowing = (trace: () => void, width: number, color: string) => {
      for (const [line, alpha, blur] of [[width * 3.2, 0.25, 26], [width, 1, 8]] as const) {
        pen.save();
        Object.assign(pen, { lineWidth: line, strokeStyle: color, globalAlpha: alpha, shadowColor: color, shadowBlur: blur, lineCap: 'round', lineJoin: 'round' });
        trace();
        pen.stroke();
        pen.restore();
      }
    };
    for (const [a, b] of edges) {
      const [[ax, ay], [bx, by]] = [mid(a), mid(b)];
      glowing(() => {
        pen.beginPath();
        pen.moveTo(ax, ay);
        pen.lineTo((ax + bx) / 2, ay);
        pen.lineTo((ax + bx) / 2, by);
        pen.lineTo(bx, by);
      }, 5, tint);
    }
    for (const [x, y, bw, bh, kind] of nodes) {
      const [px, py, pw, ph] = [x * w, y * h, bw * w, bh * h];
      const shape = () => {
        pen.beginPath();
        if (kind === 'diamond') {
          pen.moveTo(px + pw / 2, py);
          pen.lineTo(px + pw, py + ph / 2);
          pen.lineTo(px + pw / 2, py + ph);
          pen.lineTo(px, py + ph / 2);
          pen.closePath();
        } else pen.roundRect(px, py, pw, ph, Math.min(pw, ph) * 0.32);
      };
      shape();
      pen.fillStyle = 'rgba(200,245,255,0.28)';
      pen.fill();
      glowing(shape, 6, '#e8fbff');
      if (kind === 'box') {
        pen.fillStyle = 'rgba(255,255,255,0.75)';
        pen.beginPath();
        pen.roundRect(px + pw * 0.2, py + ph * 0.42, pw * 0.6, ph * 0.16, 4);
        pen.fill();
      }
    }
  });
}

/** One of her lights, by night and by day: a colour and how strong it is at full. */
type Shade = readonly [color: string, opacity: number];
interface Light {
  readonly material: Material & { color: { set(c: string): unknown } };
  readonly night: Shade;
  readonly day: Shade;
}

const UPPER: readonly Node[] = [
  [0.02, 0.5, 0.15, 0.13, 'box'],
  [0.26, 0.3, 0.16, 0.13, 'box'],
  [0.28, 0.58, 0.12, 0.14, 'diamond'],
  [0.52, 0.12, 0.17, 0.13, 'box'],
  [0.53, 0.42, 0.16, 0.13, 'box'],
  [0.78, 0.16, 0.16, 0.13, 'box'],
];
const LOWER: readonly Node[] = [
  [0.02, 0.18, 0.2, 0.17, 'box'],
  [0.34, 0.3, 0.2, 0.17, 'box'],
  [0.4, 0.62, 0.15, 0.19, 'diamond'],
  [0.68, 0.48, 0.22, 0.17, 'box'],
];

export class Fairy extends Group {
  private readonly wings: Group[] = [];
  private readonly wand = new Vector3(0.29, 0.02, 0.07);
  private readonly glows: Light[] = [];
  /** Her dress, which glows by night and is a deeper blue by day. */
  private readonly dress: MeshPhysicalMaterial;
  private day = false;

  constructor(kit: Materials) {
    super();
    const skin = kit.skin('#ffe6d6', { roughness: 0.4, emissive: '#ffd9c4', emissiveIntensity: 0.32, sheen: 0.8, sheenColor: '#ffffff', clearcoat: 0.5 });
    const dress = (this.dress = kit.skin('#bfeeff', { roughness: 0.3, emissive: '#4fc8f0', emissiveIntensity: 0.45, clearcoat: 0.8 }));
    const hair = kit.skin('#f3c35b', { roughness: 0.35, emissive: '#c48a1a', emissiveIntensity: 0.35, clearcoat: 0.6 });
    const part = (...args: Parameters<Materials['part']>) => {
      const mesh = kit.part(...args);
      mesh.castShadow = false;
      return mesh;
    };
    const limb = (a: Vector3, b: Vector3, r: number) => {
      const mesh = part(this, new CapsuleGeometry(r, a.distanceTo(b), 6, 12), skin);
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    };
    /* a bell of a dress, cinched at the waist; legs trailing back in flight */
    const bell = [[0, 0.1], [0.03, 0.1], [0.036, 0.06], [0.028, 0.02], [0.045, -0.02], [0.075, -0.09], [0.095, -0.13], [0.09, -0.14], [0, -0.14]];
    part(this, new LatheGeometry(bell.map(([x, y]) => new Vector2(x, y)), 32), dress);
    for (const s of [-1, 1]) limb(new Vector3(s * 0.022, -0.13, 0), new Vector3(s * 0.03, -0.21, -0.05 - (s + 1) * 0.02), 0.011);
    /* her head, a bun on top, her face */
    part(this, new SphereGeometry(0.052, 24, 18), skin, [0, 0.16, 0]);
    part(this, new SphereGeometry(0.056, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.36), hair, [0, 0.163, -0.004]);
    part(this, new SphereGeometry(0.026, 16, 12), hair, [0, 0.222, -0.02]);
    for (const s of [-1, 1]) {
      part(this, new SphereGeometry(0.0075, 10, 8), kit.skin('#1d2640', { roughness: 0.2, clearcoat: 1 }), [s * 0.019, 0.158, 0.047]);
      part(this, new SphereGeometry(0.009, 10, 8), kit.skin('#ff9fa0', { roughness: 0.6, transparent: true, opacity: 0.5 }), [s * 0.029, 0.142, 0.043], [1, 0.6, 0.4]);
    }
    part(this, new CylinderGeometry(0.012, 0.015, 0.03, 12), skin, [0, 0.11, 0]);
    /* her arms: the right one out with the wand, the left one open */
    const shoulder = (s: number) => new Vector3(s * 0.034, 0.085, 0);
    limb(shoulder(1), new Vector3(0.1, 0.1, 0.05), 0.009);
    limb(new Vector3(0.1, 0.1, 0.05), new Vector3(0.155, 0.14, 0.08), 0.008);
    limb(shoulder(-1), new Vector3(-0.08, 0.04, 0.03), 0.009);
    limb(new Vector3(-0.08, 0.04, 0.03), new Vector3(-0.12, 0.07, 0.07), 0.008);
    const stick = part(this, new CapsuleGeometry(0.004, this.wand.distanceTo(new Vector3(0.158, 0.143, 0.082)), 4, 8), kit.skin('#f6cf6a', { metalness: 1, roughness: 0.2, emissive: '#8a6010', emissiveIntensity: 0.6 }));
    const hand = new Vector3(0.158, 0.143, 0.082);
    stick.position.copy(hand).add(this.wand).multiplyScalar(0.5);
    stick.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), this.wand.clone().sub(hand).normalize());
    /* the wand's star: white in a green halo by night; by day a gold core in a deeper gold */
    for (const [size, night, day] of [[0.09, ['#ffffff', 1], ['#e6a800', 1]], [0.34, ['#9ff0c8', 0.75], ['#ffb800', 0.7]]] as const) {
      const star = kit.glow(night[0], size, night[1]);
      star.position.copy(this.wand);
      this.add(star);
      this.glows.push({ material: star.material, night, day });
    }
    /* her wings: node diagrams in light, two each side, swept back */
    const material = (nodes: readonly Node[], edges: readonly (readonly [number, number])[], tint: string) =>
      kit.keep(new MeshBasicMaterial({ map: kit.keep(wing(nodes, edges, tint)), transparent: true, side: DoubleSide, depthWrite: false, blending: AdditiveBlending, toneMapped: false }));
    const upper = material(UPPER, [[0, 1], [0, 2], [1, 3], [1, 4], [3, 5]], '#7fe3ff');
    const lower = material(LOWER, [[0, 1], [0, 2], [1, 3]], '#ffd77a');
    this.glows.push({ material: upper, night: ['#ffffff', 1], day: ['#1683c4', 1] }, { material: lower, night: ['#ffffff', 1], day: ['#c98a00', 1] });
    for (const s of [-1, 1]) {
      const pivot = new Group();
      pivot.position.set(s * 0.012, 0.075, -0.035);
      pivot.userData.side = s;
      this.add(pivot);
      this.wings.push(pivot);
      for (const [skinOf, w, h, y, tilt] of [[upper, 0.34, 0.255, 0.12, 0.35], [lower, 0.22, 0.165, -0.01, -0.45]] as const) {
        const plane = new Mesh(kit.keep(new PlaneGeometry(w, h)), skinOf);
        plane.position.set((s * w) / 2, y - 0.075 + h * 0.08, 0);
        plane.scale.x = s;
        plane.rotation.z = s * tilt * 0.6;
        plane.renderOrder = 8;
        pivot.add(plane);
      }
    }
    /* her halo: by day a faint blue, the white one gone (white does not read on a bright page) */
    for (const [size, y, night, day] of [[0.75, 0.06, ['#9fe6ff', 0.42], ['#6cc4ec', 0.22]], [0.22, 0.08, ['#ffffff', 0.5], ['#ffffff', 0]]] as const) {
      const halo = kit.glow(night[0], size, night[1]);
      halo.position.set(0, y, y === 0.08 ? 0.04 : 0);
      this.add(halo);
      this.glows.push({ material: halo.material, night, day });
    }
    this.visible = false;
  }

  /** Her wings beat with the clock; `much` is how far she has appeared (0 gone, 1 here). */
  draw(clock: number, much: number, size = 1) {
    this.visible = much > 0.01;
    const beat = Math.sin(clock * 9);
    for (const pivot of this.wings) pivot.rotation.y = (pivot.userData.side as number) * (0.55 + 0.35 * beat);
    for (const { material, night, day } of this.glows) material.opacity = Math.min(1, much) * (this.day ? day : night)[1];
    this.scale.setScalar(2.3 * size * (0.4 + 0.6 * much));
    this.updateMatrixWorld(true);
  }

  /** Night (her light added to a dark room) or day (laid on a bright page in deeper colours). */
  setDay(day: boolean) {
    if (day === this.day) return;
    this.day = day;
    const blending: Blending = day ? NormalBlending : AdditiveBlending;
    for (const { material, night, day: lit } of this.glows) {
      material.color.set((day ? lit : night)[0]);
      material.blending = blending;
      material.needsUpdate = true;
    }
    this.dress.color.set(day ? '#6cc6ef' : '#bfeeff');
    this.dress.emissive.set(day ? '#1478b0' : '#4fc8f0');
    this.dress.emissiveIntensity = day ? 0.2 : 0.45;
  }

  /** Where her wand's lit tip is, in the world. */
  tip(): Vector3 {
    return this.localToWorld(this.wand.clone());
  }
}
