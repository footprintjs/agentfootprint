/**
 * Where everything stands on the table. The table's top is at height 0; one unit is about a hand's width. The laptop
 * is on the left, the lamp behind it; the story plays on the right half of the table, where the light lands.
 */
import { Box3, Vector3 } from 'three';
import { GLASS } from './record';

export type Spot = readonly [x: number, z: number];

export const LAPTOP = { x: -2.9, z: 0.55, turn: 0.32 } as const;
/** The middle of the set, on the table. */
export const STAGE = { x: 1.3, z: -0.2, r: 1.75 } as const;
export const MODEL_AT: Spot = [STAGE.x, STAGE.z - 0.15];
/** The record floats upright behind the cast: the middle of its foot, just over the model's halo. */
export const GLASS_FOOT = new Vector3(STAGE.x, 1.02, STAGE.z - 1.5);

/**
 * The seats round the model, in turn: the first goes to the tool the model calls. Front and back seats stand at
 * different widths, so from the camera no tool (nor its name plate) is hidden behind another.
 */
const SEATS: readonly Spot[] = [
  [0.95, 0.7],
  [-0.95, 0.7],
  [-1.55, -0.35],
  [1.55, -0.35],
  [-0.75, -1.0],
  [0.75, -1.0],
  [-1.6, 0.45],
];
export function seatOf(i: number): Spot {
  const [x, z] = SEATS[i % SEATS.length]!;
  const ring = Math.floor(i / SEATS.length) * 0.25;
  return [STAGE.x + x * (1 + ring), STAGE.z + z * (1 + ring)];
}

/** Where the framework stands: at home, at the model's right hand, beside the tool it brings a call to. */
export const HOME: Spot = [STAGE.x - 0.4, STAGE.z + 0.82];
export const AT_MODEL: Spot = [STAGE.x + 0.44, STAGE.z + 0.3];
export const besideTool = ([x, z]: Spot): Spot => [x - 0.4, z + 0.06];

/**
 * Where the side boards go: beside the record (its top at `top`) on a wide screen; on a tall one in front of the cast,
 * under the record's foot, so a board never covers a line.
 */
export function boardAt(side: 'left' | 'right', w: number, h: number, tall: boolean, top: number): Vector3 {
  if (tall) return new Vector3(STAGE.x, GLASS_FOOT.y - 0.06 - h / 2, STAGE.z + 0.55);
  const x = GLASS_FOOT.x + (side === 'left' ? -1 : 1) * (GLASS.w / 2 + 0.3 + w / 2);
  return new Vector3(x, top - h / 2, GLASS_FOOT.z + 0.15);
}

const box = (min: readonly number[], max: readonly number[]) => new Box3(new Vector3(...min), new Vector3(...max));
const desk = box([LAPTOP.x - 1.0, 0, LAPTOP.z - 0.8], [LAPTOP.x + 1.05, 1.25, LAPTOP.z + 0.75]);
const room = box([LAPTOP.x - 1.1, 0, STAGE.z - 1.0], [STAGE.x + 1.55, 1.3, LAPTOP.z + 0.8]);
const cast = box([STAGE.x - 1.85, 0, STAGE.z - 1.3], [STAGE.x + 1.85, 1.05, STAGE.z + 1.0]);

/**
 * The parts of the room a shot can hold, each as two boxes (the same one twice when it is one), so a shot of the cast
 * and the record behind it holds the two and not the empty air in front of the record. `glass`: what the record takes up.
 */
export const framesOf = (glass: Box3) =>
  ({
    desk: [desk, desk],
    room: [room, room],
    stage: [cast, glass],
    record: [glass, glass],
  }) as const satisfies Record<string, readonly [Box3, Box3]>;
type Frames = ReturnType<typeof framesOf>;
export type FrameName = keyof Frames;
