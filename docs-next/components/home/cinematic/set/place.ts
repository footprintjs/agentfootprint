/**
 * Places on the table. The table's top is at height 0; one unit is about a hand's width; at turn 0 a thing faces +z.
 */

export type Spot = readonly [x: number, z: number];
/** A place to stand: where, and which way it faces. */
export type Seat = readonly [x: number, z: number, turn: number];
/** Where a set piece stands on the table, and its turn. */
export interface Placed {
  readonly x: number;
  readonly z: number;
  readonly turn: number;
}
/** An ellipse of the table: a stage of light, say. */
export interface Ellipse {
  readonly x: number;
  readonly z: number;
  readonly rx: number;
  readonly rz: number;
}

/** Standing at `x, z`, facing the point `to`. */
export const facing = (x: number, z: number, to: Spot): Seat => [x, z, Math.atan2(to[0] - x, to[1] - z)];
