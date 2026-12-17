/**
 * Who walks where when on the How we debug floor, and where the camera looks. The floor is the How it works floor
 * (clay/floor.ts): You, the record board, the model in its ring of tools. Here the run is already over and saved, so the
 * agent stands still; You walk back from the wrong answer, one read at a time. Every moment is a pure function of the
 * cursor, so the scene can go backwards. No value about the run is written here: those all come from walk.json.
 */
import { RING, TOOL, X } from '../../clay/floor';
import { stopClock, through } from '../../clay/math';
import { BOARD } from '../../clay/record';
import { DEBUG_CHAPTERS, T, startOf } from '../timeline';
import type { DebugWalk } from '../types';

export interface DebugLabels {
  readonly data: DebugWalk;
}

/** The stops, numbered as the rail numbers them. Stop k runs from k to k + 1 on the scene's cursor. */
export const S = { wrong: 1, who: 2, saw: 3, born: 4, tool: 5, explain: 6, more: 7, limits: 8 } as const;
/** The film's time (beats, timeline.ts) as stops: 0 is the opening, 1 the wrong answer … 8 the limits, 9 the end. */
export const stopAt = stopClock(DEBUG_CHAPTERS.map(startOf), T.end);

/** The account board ("Explain this answer") stands where How it works puts your app's plan: left of You. */
export const ACCOUNT = { x: X.app, z: BOARD.z, w: 7.4, h: 7.2 } as const;

type Spot = readonly [x: number, z: number];
const FRONT = 0.75;
const stay = (from: number, to: number, [x, z]: Spot) => [[from, x, z], [to, x, z]] as const;
/** Where You stand to read: by the board's right edge, under the tags. */
const AT_BOARD: Spot = [X.record + BOARD.w / 2 + 1.1, FRONT];
const AT_MODEL: Spot = [X.model - 2.5, RING.z + 2.3];
const AT_TOOL: Spot = [TOOL.x - 2.3, TOOL.z + 2.2];
const HOME: Spot = [X.you, FRONT];
/** You: given the answer at home, then to the board, the model, the board again, along the thread to the station, and to the account. */
const YOU = [
  ...stay(0, 2.04, HOME), ...stay(2.3, 2.98, AT_BOARD), ...stay(3.22, 3.96, AT_MODEL), ...stay(4.2, 4.46, AT_BOARD),
  ...stay(4.78, 5.96, AT_TOOL), ...stay(6.34, 10, [ACCOUNT.x + ACCOUNT.w / 2 + 1.0, FRONT]),
];
export const youAt = (p: number) => through(YOU, p, 1);
export const youZ = (p: number) => through(YOU, p, 2);

/** The agent: still, beside the board, for every read. It walks only when a tool runs it again (stop 7). */
const REST: Spot = [X.record - BOARD.w / 2 - 0.8, FRONT];
const AGENT = [...stay(0, 7.08, REST), ...stay(7.36, 7.86, AT_MODEL), ...stay(8.2, 10, REST)];
export const agentAt = (p: number) => through(AGENT, p, 1);
export const agentZ = (p: number) => through(AGENT, p, 2);

type Key = readonly [p: number, x: number, wide: number, tall?: number, z?: number, lift?: number];
/** Looking into the ring: a little further back, and a little more from above, so the stations behind the model show. */
const IN = [-2.2, 0.3] as const;
/**
 * Where the camera looks: when, the middle, how much of the floor is to be seen across, how high (10.6 when not said),
 * how far back, and how much from above. Wide at the opening, then on each read in turn. On a phone it follows what moves.
 */
const WIDE: readonly Key[] = [
  [0, -3, 37, 10.6, -1.6, 0.3], [0.9, -3, 37, 10.6, -1.6, 0.3], [1.06, 0, 36, 10.6, -1.6, 0.3], [1.45, 0, 36, 10.6, -1.6, 0.3], [1.62, -9, 20], [1.96, -9, 20],
  [2.12, 4.2, 25, 10.6, -1.4], [2.96, 4.2, 25, 10.6, -1.4],
  [3.12, 11.4, 16, 10.6, ...IN], [3.96, 11.4, 16, 10.6, ...IN],
  [4.12, 1.6, 22, 10.6, -1.2], [4.5, 1.6, 22, 10.6, -1.2], [4.72, 3.4, 24, 10.6, -1.2], [4.96, 3.4, 24, 10.6, -1.2],
  [5.12, 9.6, 15, 10.6, ...IN], [5.96, 9.6, 15, 10.6, ...IN],
  [6.14, -15.6, 16.5], [6.96, -15.6, 16.5],
  [7.12, 11.6, 19, 10.6, ...IN], [7.96, 11.6, 19, 10.6, ...IN],
  [8.12, -2.8, 42, 10.6, -1.2, 0.3], [9.05, -2.8, 42, 10.6, -1.2, 0.3],
];
const NARROW: readonly Key[] = [
  [0, -3, 33, 10.6, -1.6, 0.3], [0.92, -3, 33, 10.6, -1.6, 0.3], [1.06, 6, 12, 7.4, ...IN], [1.36, 6, 12, 7.4, ...IN], [1.6, -11.6, 10, 7], [1.96, -11.6, 10, 7],
  [2.1, -1.4, 13.5], [2.5, -1.4, 13.5], [2.62, 6, 16.5, 10.6, -1.4], [2.96, 6, 16.5, 10.6, -1.4],
  [3.12, 12, 9.5, 7.4, ...IN], [3.96, 12, 9.5, 7.4, ...IN],
  [4.1, -0.4, 13.5], [4.5, -0.4, 13.5], [4.7, 5.4, 13, 10.6, -1.2], [4.96, 5.4, 13, 10.6, -1.2],
  [5.12, 7.8, 13, 8.4, ...IN], [5.96, 7.8, 13, 8.4, ...IN],
  [6.14, -17.4, 9.6], [6.96, -17.4, 9.6],
  [7.12, 11.2, 12, 9.6, ...IN], [7.96, 11.2, 12, 9.6, ...IN],
  [8.1, -2.8, 36, 10.6, -1.2, 0.3], [9.05, -2.8, 36, 10.6, -1.2, 0.3],
];
const full = (keys: readonly Key[]) => keys.map(([at, x, across, tall = 10.6, z = 0, lift = 0.2]) => [at, x, across, tall, z, lift]);
const KEYS = { wide: full(WIDE), narrow: full(NARROW) };
export const lookAt = (p: number, narrow: boolean) => {
  const keys = narrow ? KEYS.narrow : KEYS.wide;
  return { x: through(keys, p, 1), wide: through(keys, p, 2), tall: through(keys, p, 3), z: through(keys, p, 4), lift: through(keys, p, 5) };
};
