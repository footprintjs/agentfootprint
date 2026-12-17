/**
 * Where everything stands on this page's table. The table's top is at height 0; one unit is about a hand's width. The
 * laptop is on the left, the lamp behind it; the glass record stands on the right, turned a little towards the laptop.
 * Between them a ring of light is the stage: the model (a hologram on its base) in the middle, the weather station
 * (weather) and the magnifying glass (search) apart from it, and the postman (the framework), who walks between them.
 * He stands to the left of what he hands things to, facing it, so a camera from the front right sees his face. The
 * laptop and the glass stand outside the ring.
 */
import { Box3, Vector3 } from 'three';
import { around } from '../../cinematic/camera/frames';
import { facing, type Seat } from '../../cinematic/set/place';

export const LAPTOP = { x: -3.55, z: 0.45, turn: 0.45 } as const;
export const MODEL_AT = { x: -0.35, z: -0.55, turn: -0.6, size: 0.85 } as const;
export const GLASS_AT = { x: 3.75, z: -0.5, turn: -0.42 } as const;

/** The ring of light the cast stands in: an ellipse on the table, clear of the laptop and the glass. */
export const POOL = { x: -0.05, z: -0.05, rx: 2.6, rz: 1.35 } as const;

/** How big the tools stand beside the postman, who is the story's main figure. */
export const TOOL_SIZE = 0.85;
/** The weather station stands a little larger than the magnifying glass. */
export const TOOL_SIZES: Readonly<Record<string, number>> = { weather: 0.95 };
/** Where each tool stands, by the tool's name. */
export const TOOL_SEATS: Readonly<Record<string, Seat>> = {
  weather: [1.1, -0.42, -0.4],
  search: [-1.55, -0.72, 0.35],
};

/** Where the postman stands: home (by the laptop), handing to the model, at the weather tool, before the record. */
export const HOME: Seat = [-1.85, 0.62, 0.35];
export const AT_MODEL: Seat = facing(-0.97, -0.3, [MODEL_AT.x, MODEL_AT.z]);
export const AT_TOOL: Seat = facing(0.5, -0.26, [TOOL_SEATS.weather![0], TOOL_SEATS.weather![1]]);
/** Where he passes in front of the model on his way to the tool and back, clear of it. */
export const PAST_MODEL: Seat = [-0.4, 0.05, Math.PI / 2];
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
    him: around(him, [-0.85, 0.85], [0, 1.45], [-0.5, 0.55]),
    near: around(him, [-0.55, 0.55], [0.1, 1.4], [-0.3, 0.35]),
    flight: withGlass(around(him, [-0.6, 0.6], [0, 1.45], [-0.4, 0.5])),
    record: withGlass(box([1.4, 0, -0.6], [2.6, 1.3, 0.8])),
    lines: lines.clone(),
  } as const;
};
export type FrameName = keyof ReturnType<typeof framesOf>;
