/**
 * Where everything stands on the table. The table's top is at height 0; one unit is about a hand's width. The laptop
 * is on the left, the lamp behind it; the brain stands in the middle with the tools resting round it; the glass record
 * stands on the right, turned a little towards the laptop.
 */
import { Box3, Vector3 } from 'three';

export type Spot = readonly [x: number, z: number];
/** A place to rest: where, and which way it turns. */
export type Seat = readonly [x: number, z: number, turn: number];

export const LAPTOP = { x: -3.0, z: 0.35, turn: 0.45 } as const;
export const BRAIN = { x: -0.1, z: -0.5, turn: -0.85, size: 1.2 } as const;
export const GLASS_AT = { x: 2.85, z: -0.45, turn: -0.42 } as const;

/** The pool of light the set rises out of: an ellipse under the cast and the record. */
export const POOL = { x: 0.9, z: -0.35, rx: 3.1, rz: 1.75 } as const;

/** Where the footprint stands: by the laptop, at the brain's side, beside the tool at work, in front of the record. */
export const HOME: Spot = [-1.72, 0.66];
export const AT_BRAIN: Spot = [0.42, 0.55];
export const AT_TOOL: Spot = [-0.5, 0.78];
export const AT_CHECK: Spot = [0.85, 0.72];

/** Where the tool whose turn it is comes, up beside the brain, and how it turns there. */
export const TOOL_SPOT: Seat = [-1.28, 0.06, 0.4];

/**
 * Where the tools rest the whole film: the ones that stand up at the back, the ones that lie flat at the front
 * corners, where the camera sees them from above. A tool past the seats takes the next ring out.
 */
const UPRIGHT: readonly Seat[] = [
  [-1.95, -1.3, 0.45],
  [1.05, -1.6, -0.3],
  [-0.85, -1.95, 0.1],
];
const LYING: readonly Seat[] = [
  [-1.4, 1.5, 0.55],
  [1.05, 1.5, -0.35],
  [-0.1, 1.7, 0.12],
];
export function seatOf(lies: boolean, i: number): Seat {
  const seats = lies ? LYING : UPRIGHT;
  const [x, z, turn] = seats[i % seats.length]!;
  const ring = 1 + Math.floor(i / seats.length) * 0.3;
  return [x * ring, z * ring, turn];
}

/** The lane in front of the cast where the threads of light run, side by side, to the record. */
export const LANE_Z = 0.74;
export const LANE_GAP = 0.022;

const box = (min: readonly number[], max: readonly number[]) => new Box3(new Vector3(...min), new Vector3(...max));

/**
 * The parts of the room a shot can hold. `glass` is what the record takes up, so a shot of the cast and the record
 * holds the two and nothing more. `lines` is the pane's top part, where a phone watches the first lines written.
 */
export const framesOf = (glass: Box3, lines: Box3) => {
  const withGlass = (b: Box3) => b.clone().union(glass);
  return {
    desk: box([-4.05, 0, -0.95], [-1.35, 1.2, 1.05]),
    table: withGlass(box([-4.0, 0, -1.1], [1.0, 1.35, 1.0])),
    pick: box([-3.9, 0, -1.0], [0.85, 1.3, 0.95]),
    write: withGlass(box([-2.0, 0, -1.0], [1.0, 1.3, 0.95])),
    cast: box([-2.05, 0, -1.35], [1.05, 1.38, 1.0]),
    tool: box([-1.95, 0, -0.75], [0.9, 1.3, 0.95]),
    record: glass.clone(),
    /* a phone's closer shots */
    home: box([-3.1, 0, -0.6], [-1.35, 1.2, 0.95]),
    brain: box([-0.95, 0, -1.0], [0.85, 1.42, 0.85]),
    spot: box([-1.85, 0, -0.35], [0.1, 1.0, 1.0]),
    lines: lines.clone(),
  } as const;
};
export type FrameName = keyof ReturnType<typeof framesOf>;
