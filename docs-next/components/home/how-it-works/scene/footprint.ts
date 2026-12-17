/**
 * The framework: the yellow footprint of the AgentFootprint logo, its exact outline (footprintShape.ts) made a solid
 * of crayon wax with rounded edges, the logo's face on both sides. It is the messenger and the only one that writes
 * the record. It walks by rocking from heel to toe on its rounded heel, and carries each message on its toes.
 */
import { ExtrudeGeometry, Group, Mesh, Shape, Vector2, Vector3 } from 'three';
import { OUTLINES, WIDE } from './footprintShape';
import type { Kit } from './kit';
import { logoFace } from './logoFace';

/** How tall it stands, and how thick the wax is, in the table's units. */
export const FOOT = { tall: 0.72, thick: 0.075 } as const;

export interface FootPose {
  readonly x: number;
  readonly z: number;
  /** Which way its face turns, round the up axis. */
  readonly turn: number;
  /** Its rock in its own plane: + tips its toes the way it walks, - sits it back on its heel. */
  readonly lean: number;
  /** How high a step lifts it. */
  readonly lift: number;
}

export class Footprint extends Group {
  private readonly rocker = new Group();
  private readonly hold = new Group();

  constructor(kit: Kit) {
    super();
    const shapes = OUTLINES.map((outline) => {
      const points: Vector2[] = [];
      for (let i = 0; i < outline.length; i += 2) points.push(new Vector2(outline[i]!, outline[i + 1]!));
      return new Shape(points);
    });
    const depth = FOOT.thick / FOOT.tall;
    const geometry = kit.keep(new ExtrudeGeometry(shapes, { depth, bevelEnabled: true, bevelThickness: 0.022, bevelSize: 0.014, bevelSegments: 3, curveSegments: 1 }));
    geometry.translate(-WIDE / 2, 0.014, -depth / 2);
    geometry.scale(FOOT.tall, FOOT.tall, FOOT.tall);
    const face = kit.keep(logoFace());
    face.repeat.set(1 / WIDE, 1);
    const wax = kit.skin('#ffffff', { map: face, roughness: 0.62, clearcoat: 0.25, clearcoatRoughness: 0.5, sheen: 0.4, sheenColor: '#fff1a0' });
    const edge = kit.skin('#d29a0e', { roughness: 0.66, clearcoat: 0.12, sheen: 0.3, sheenColor: '#ffe08a' });
    const solid = new Mesh(geometry, [wax, edge]);
    solid.castShadow = solid.receiveShadow = true;
    this.rocker.add(solid);
    this.add(this.rocker);
    /* what it carries rides on its toes */
    this.hold.position.set(0.02, FOOT.tall + 0.09, 0);
    this.rocker.add(this.hold);
  }

  pose(o: FootPose) {
    this.position.set(o.x, o.lift, o.z);
    this.rotation.y = o.turn;
    /* rolling on the round heel: the point it rests on moves the way it tips */
    this.rocker.rotation.z = -o.lean;
    this.rocker.position.x = o.lean * 0.16 * FOOT.tall;
    this.updateMatrixWorld(true);
  }

  /** Where what it carries sits, in the world. */
  carry(): Vector3 {
    return this.hold.getWorldPosition(new Vector3());
  }
}
