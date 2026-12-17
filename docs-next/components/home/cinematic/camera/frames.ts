/**
 * What a shot holds: boxes in the room, and the points the camera must keep on screen besides (a card that shows, a
 * character near the shot). `around` follows a character: a box round where it stands now.
 */
import { Box3, Vector3 } from 'three';
import { clamp } from '../motion/math';
import { corners } from './fit';

/** A box `[x0, x1]`, `[y0, y1]`, `[z0, z1]` round the point `at` on the table (its own y is ignored). */
export const around = (at: Vector3, x: readonly [number, number], y: readonly [number, number], z: readonly [number, number]) =>
  new Box3(new Vector3(at.x + x[0], y[0], at.z + z[0]), new Vector3(at.x + x[1], y[1], at.z + z[1]));

/** How much something off the shot still pulls the camera: fully near the shot, not at all far from it. */
export const pull = (box: Box3, at: Vector3) => 1 - clamp((box.distanceToPoint(at) - 0.15) / 0.25);

/** The points a shot of `box` keeps: its corners, and each extra point drawn towards the box by `1 - weight`. */
export class Framing {
  readonly points: Vector3[];

  constructor(readonly box: Box3) {
    this.points = corners(box);
  }

  keep(at: Vector3, weight: number) {
    if (weight > 0.001) this.points.push(this.box.clampPoint(at, new Vector3()).lerp(at, weight));
  }
}
