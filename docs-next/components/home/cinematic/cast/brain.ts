/**
 * The model, as a brain on a walnut plinth with a brass ring. Each hemisphere is a sphere bent into a brain's outline
 * (a flat inner face, a domed top, the temporal lobe hanging at the front, the occipital lobe narrowing behind); the
 * folds are its skin (brainSkin.ts). It reads what the framework brings it and answers; it never holds a pen.
 */
import { BufferAttribute, CylinderGeometry, Group, Mesh, SphereGeometry, Vector3, type BufferGeometry, type MeshPhysicalMaterial } from 'three';
import { CORTEX, FOLIA, brainSkin } from './brainSkin';
import { brass, walnut } from '../look/finishes';
import type { Materials } from '../look/materials';

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A hemisphere bent into shape. `foldAmt` quiets the folds on the flat inner face. */
function hemisphere(side: 1 | -1, detail: number): BufferGeometry {
  const geometry = new SphereGeometry(1, Math.round(360 * detail), Math.round(260 * detail));
  geometry.rotateZ(Math.PI / 2);
  const at = geometry.attributes.position as BufferAttribute;
  const amount = new Float32Array(at.count);
  const v = new Vector3();
  for (let i = 0; i < at.count; i++) {
    v.fromBufferAttribute(at, i);
    const { x, y, z } = v;
    let px = x * (x < 0 ? 0.12 : 0.5);
    let py = y * (y < 0 ? 0.3 : 0.46) + 0.04 * Math.cos(z * 1.3);
    let pz = z * 0.7;
    const temporal = Math.exp(-(((z - 0.15) / 0.34) ** 2)) * smooth(-0.1, 0.6, x) * smooth(0.2, -0.7, y);
    py -= 0.15 * temporal;
    px += 0.05 * temporal;
    py -= 0.07 * smooth(0.45, 1, z) * (y < 0 ? 1 : 0.2);
    py += 0.03 * smooth(-0.3, -0.9, z) * (y > 0 ? 1 : 0);
    px *= 1 - 0.22 * smooth(-0.45, -1, z);
    /* the lateral fissure's notch, which the skin deepens */
    const notch = smooth(0.15, 0.38, px) * smooth(-0.38, -0.1, pz) * smooth(0.52, 0.3, pz) * Math.exp(-(((py + 0.05 + 0.36 * (pz - 0.12)) / 0.03) ** 2));
    const r = Math.hypot(px, py, pz) || 1;
    [px, py, pz] = [px - (px / r) * 0.04 * notch, py - (py / r) * 0.04 * notch, pz - (pz / r) * 0.04 * notch];
    at.setXYZ(i, px * side, py, pz);
    amount[i] = 1 - 0.75 * smooth(-0.02, -0.1, px);
  }
  if (side === -1) {
    const index = geometry.index!;
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i + 1);
      index.setX(i + 1, index.getX(i + 2));
      index.setX(i + 2, a);
    }
  }
  geometry.setAttribute('foldAmt', new BufferAttribute(amount, 1));
  geometry.computeVertexNormals();
  return geometry;
}

function lump(sx: number, sy: number, sz: number, detail: number): BufferGeometry {
  const geometry = new SphereGeometry(1, Math.round(200 * detail), Math.round(140 * detail));
  geometry.scale(sx, sy, sz);
  geometry.setAttribute('foldAmt', new BufferAttribute(new Float32Array(geometry.attributes.position!.count).fill(1), 1));
  geometry.computeVertexNormals();
  return geometry;
}

export class Brain extends Group {
  /** How much the folds glow from inside: only while the model works. */
  private readonly glow = { value: 0 };
  private readonly skins: MeshPhysicalMaterial[];

  /** `detail` thins the mesh on a phone. */
  constructor(kit: Materials, detail = 1) {
    super();
    const cortex = brainSkin(kit, CORTEX, 6.3, 0.055, this.glow);
    const folia = brainSkin(kit, FOLIA, 95, 0.014, this.glow);
    this.skins = [cortex, folia];
    const metal = brass(kit);
    kit.part(this, new CylinderGeometry(0.44, 0.48, 0.09, 64), walnut(kit, '#8a6248', 0.5, 0.5), [0, 0.045, 0]);
    kit.part(this, new CylinderGeometry(0.36, 0.36, 0.01, 64), metal, [0, 0.094, 0]);
    kit.part(this, new CylinderGeometry(0.028, 0.036, 0.16, 24), metal, [0, 0.17, -0.1]);
    const head = new Group();
    head.position.y = 0.55;
    this.add(head);
    const mesh = (geometry: BufferGeometry, skin: MeshPhysicalMaterial, at: readonly [number, number, number]) => {
      const m = new Mesh(kit.keep(geometry), skin);
      m.position.set(...at);
      m.castShadow = m.receiveShadow = true;
      head.add(m);
      return m;
    };
    for (const side of [1, -1] as const) mesh(hemisphere(side, detail), cortex, [side * 0.13, 0, 0]);
    for (const side of [1, -1]) mesh(lump(0.2, 0.12, 0.17, detail), folia, [side * 0.17, -0.2, -0.43]).rotation.x = -0.3;
    kit.part(head, new CylinderGeometry(0.075, 0.05, 0.32, 32), kit.skin('#b98078', { roughness: 0.45, clearcoat: 0.7, clearcoatRoughness: 0.25 }), [0, -0.27, -0.14]).rotation.x = 0.3;
  }

  /** `working` lights the folds from inside; `dim` turns the brain down while the check reads the record. */
  draw(working: number, dim: number) {
    this.glow.value = 0.6 * working;
    for (const skin of this.skins) skin.color.setScalar(1 - 0.45 * dim);
  }
}
