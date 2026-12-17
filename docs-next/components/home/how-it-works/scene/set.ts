/**
 * Where everything stands on the table. The table's top is at height 0; one unit is about a hand's width. The laptop
 * is on the left, the lamp behind it; the glass record stands on the right, turned a little towards the laptop. Between
 * them a ring of light is the stage: the brain (the model) in the middle, the barometer (weather) and the magnifying
 * glass (search) well apart from it, and the postman (the framework), who walks between them. The laptop and the glass
 * stand outside the ring.
 */
import { Box3, Vector3 } from 'three';

export type Spot = readonly [x: number, z: number];
/** A place to stand: where, and which way it faces. */
export type Seat = readonly [x: number, z: number, turn: number];

export const LAPTOP = { x: -3.55, z: 0.45, turn: 0.45 } as const;
export const BRAIN = { x: -0.35, z: -0.55, turn: -0.6, size: 0.84 } as const;
export const GLASS_AT = { x: 3.75, z: -0.5, turn: -0.42 } as const;

/** The ring of light the cast stands in: an ellipse on the table, clear of the laptop and the glass. */
export const POOL = { x: -0.05, z: -0.05, rx: 2.6, rz: 1.35 } as const;

/** How big the tools stand beside the postman, who is the story's main figure. */
export const TOOL_SIZE = 0.85;
/** Where each tool stands, by the tool's name. */
export const TOOL_SEATS: Readonly<Record<string, Seat>> = {
  weather: [1.45, -0.35, -0.4],
  search: [-1.55, -0.72, 0.35],
};

/** Standing at `x, z`, facing the point `to`. */
const facing = (x: number, z: number, to: readonly [number, number]): Seat => [x, z, Math.atan2(to[0] - x, to[1] - z)];

/** Where the postman stands: home (by the laptop), handing to the brain, at the weather tool, before the record. */
export const HOME: Seat = [-1.85, 0.62, 0.35];
export const AT_BRAIN: Seat = facing(-0.02, 0.32, [BRAIN.x, BRAIN.z]);
export const AT_TOOL: Seat = facing(0.98, 0.25, [TOOL_SEATS.weather![0], TOOL_SEATS.weather![1]]);
export const AT_CHECK: Seat = facing(2.0, 0.5, [GLASS_AT.x, GLASS_AT.z + 0.6]);
/** Where he hands what reaches you to the laptop's screen. */
export const AT_LAPTOP: Seat = facing(-2.4, 0.82, [LAPTOP.x, LAPTOP.z]);

const box = (min: readonly number[], max: readonly number[]) => new Box3(new Vector3(...min), new Vector3(...max));

/**
 * The parts of the room a shot can hold. `glass` is what the record takes up; `him` is the postman's medium shot,
 * wherever he is; `flight` holds him and the glass while a step's lines fly there. `lines` is the pane's top part,
 * where a phone reads the record.
 */
export const framesOf = (glass: Box3, lines: Box3, him: Vector3) => {
  const withGlass = (b: Box3) => b.clone().union(glass);
  return {
    desk: box([-4.4, 0, -0.95], [-1.9, 1.2, 1.25]),
    stage: withGlass(box([-4.3, 0, -1.4], [2.6, 1.3, 1.35])),
    him: box([him.x - 0.85, 0, him.z - 0.5], [him.x + 0.85, 1.45, him.z + 0.55]),
    near: box([him.x - 0.55, 0.1, him.z - 0.3], [him.x + 0.55, 1.4, him.z + 0.35]),
    flight: withGlass(box([him.x - 0.6, 0, him.z - 0.4], [him.x + 0.6, 1.45, him.z + 0.5])),
    record: withGlass(box([1.4, 0, -0.6], [2.6, 1.3, 0.8])),
    lines: lines.clone(),
  } as const;
};
export type FrameName = keyof ReturnType<typeof framesOf>;
