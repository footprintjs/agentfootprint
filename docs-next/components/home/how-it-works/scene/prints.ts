/**
 * The glowing prints the footprint leaves on the table, one per step, the logo's own outline in light. A print from a
 * plain step fades as the footprint walks on; a print from a step that wrote the record stays lit, since threads of
 * light run from it to the lines it wrote. All of them are one instanced mesh.
 */
import { AdditiveBlending, CanvasTexture, Color, DoubleSide, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three';
import { WIDE } from './footprintShape';
import type { Kit } from './kit';
import { tracePath } from './logoFace';
import { win } from './math';

/** One step: when, where, which way it walked (round the up axis, 0 towards the camera), mirrored or not, and whether it wrote the record. Steps come in order of `p`. */
export interface Step {
  readonly p: number;
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly left: boolean;
  readonly writes: boolean;
}

const LONG = 0.26;

function printTexture(): CanvasTexture {
  const h = 256;
  const w = Math.round(h * WIDE);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w + 48, h + 48];
  const pen = canvas.getContext('2d')!;
  pen.translate(24, 24);
  tracePath(pen, w, h);
  pen.shadowColor = 'rgba(255, 190, 40, 0.9)';
  pen.shadowBlur = 22;
  pen.fillStyle = '#ffd23a';
  pen.fill();
  pen.shadowBlur = 0;
  pen.fillStyle = 'rgba(255, 250, 220, 0.6)';
  pen.fill();
  return new CanvasTexture(canvas);
}

export class Prints extends InstancedMesh {
  private readonly tint = new Color();

  constructor(
    kit: Kit,
    private readonly steps: readonly Step[],
  ) {
    const material = kit.keep(new MeshBasicMaterial({ map: kit.keep(printTexture()), transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide }));
    const margin = 1 + 48 / 256;
    super(kit.keep(new PlaneGeometry(LONG * WIDE * margin, LONG * margin)), material, Math.max(1, steps.length));
    const place = new Matrix4();
    const flat = new Quaternion();
    steps.forEach((step, i) => {
      /* toes along the walk: the plane's up, laid flat, points to -z; turned by heading + π it points along the walk */
      flat.setFromAxisAngle(new Vector3(0, 1, 0), step.heading + Math.PI);
      flat.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2));
      place.compose(new Vector3(step.x, 0.004, step.z), flat, new Vector3(step.left ? -1 : 1, 1, 1));
      this.setMatrixAt(i, place);
      this.setColorAt(i, this.tint.setScalar(0));
    });
    this.count = 0;
    this.frustumCulled = false;
    this.renderOrder = 4;
  }

  /** Shows the prints made by `p`, each as bright as its age leaves it. */
  draw(p: number, shown: number) {
    let n = 0;
    this.steps.forEach((step, i) => {
      if (step.p > p) return;
      n = i + 1;
      const age = p - step.p;
      const glow = step.writes ? 1 - 0.55 * win(0.05, 0.35, age) : 0.85 * (1 - win(0.1, 0.55, age));
      this.setColorAt(i, this.tint.setScalar(glow * shown));
    });
    this.count = n;
    if (this.instanceColor) this.instanceColor.needsUpdate = true;
  }
}
