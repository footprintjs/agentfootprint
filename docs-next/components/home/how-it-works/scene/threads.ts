/**
 * The threads of light from a step's print to the lines it wrote on the glass: each runs along the table in its own
 * lane in front of the cast, turns back into the clear gap in front of the glass, rises there and enters its line from
 * the left. They pass round every object, never through one. A thread runs out from the print as its line is written,
 * then stays faintly lit.
 */
import { AdditiveBlending, CatmullRomCurve3, Group, Mesh, MeshBasicMaterial, TubeGeometry, Vector3 } from 'three';
import type { Kit } from './kit';
import { lerp } from './math';
import { LANE_GAP, LANE_Z } from './set';

/** One thread: from a print to a line's start, rising at its gate in front of the glass, in lane `lane`. */
export interface Route {
  readonly from: Vector3;
  readonly to: Vector3;
  /** Out of the glass, towards the viewer. */
  readonly out: Vector3;
  /** Where it rises: on the table in front of the glass's left end. */
  readonly gate: Vector3;
  readonly lane: number;
}

const FLOOR = 0.006;
const SEGMENTS = 260;
const SIDES = 6;

function pathOf({ from, to, out, gate, lane }: Route): CatmullRomCurve3 {
  const z = LANE_Z + lane * LANE_GAP;
  const [gx, gz] = [gate.x, gate.z];
  const v = (x: number, y: number, zz: number) => new Vector3(x, y, zz);
  const points = [from.clone().setY(FLOOR), v(from.x + 0.06, FLOOR, lerp(from.z, z, 0.6))];
  const [a, b] = [from.x + 0.24, gx - 0.42];
  if (b - a > 0.12) points.push(v(a, FLOOR, z), v(b, FLOOR, z));
  else points.push(v((a + b) / 2, FLOOR, z));
  points.push(
    v(gx - 0.08, FLOOR, z - 0.12),
    v(gx, FLOOR, lerp(z, gz, 0.5)),
    v(gx, FLOOR, gz + 0.08),
    v(gx, 0.1, gz),
    v(gx, Math.max(0.22, to.y - 0.16), gz),
    to.clone().addScaledVector(out, 0.1),
    to.clone(),
  );
  return new CatmullRomCurve3(points, false, 'centripetal');
}

export class Threads extends Group {
  private readonly lines: { readonly mesh: Mesh<TubeGeometry, MeshBasicMaterial>; readonly curve: CatmullRomCurve3 }[];

  constructor(kit: Kit, routes: readonly Route[]) {
    super();
    this.lines = routes.map((route) => {
      const curve = pathOf(route);
      const material = kit.keep(new MeshBasicMaterial({ color: '#ffcc55', transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
      const mesh = new Mesh(kit.keep(new TubeGeometry(curve, SEGMENTS, 0.0045, SIDES)), material);
      mesh.renderOrder = 6;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.add(mesh);
      return { mesh, curve };
    });
  }

  /**
   * Draws thread `i`: `run` how far it has run out from its print (0 not yet, 1 at its line), `glow` how bright it is.
   * Hands back its running head while it runs.
   */
  draw(i: number, run: number, glow: number): Vector3 | null {
    const line = this.lines[i];
    if (!line) return null;
    const { mesh, curve } = line;
    mesh.visible = run > 0.001 && glow > 0.005;
    mesh.geometry.setDrawRange(0, Math.ceil(run * SEGMENTS) * SIDES * 6);
    mesh.material.opacity = glow;
    return run > 0 && run < 1 ? curve.getPointAt(run) : null;
  }
}
