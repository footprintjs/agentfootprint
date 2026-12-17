/**
 * Who stands where when on the How it stands floor, and where the camera looks. The floor is the How it works floor
 * (clay/floor.ts): your app's board, You, the record board, the model in its ring of tools. This page adds a gate in
 * front of the weather station: every call passes it before the tool runs. Every moment is a pure function of the
 * cursor, so the scene can go backwards. No value about a run is written here: those all come from stands.json.
 */
import { RING, TOOL, X } from '../../clay/floor';
import { stopClock, through } from '../../clay/math';
import { BOARD } from '../../clay/record';
import { STAND_CHAPTERS, T, startOf } from '../timeline';
import type { StandData } from '../types';

export interface StandLabels {
  readonly data: StandData;
}

/** The stops, numbered as the rail numbers them. Stop k runs from k to k + 1 on the scene's cursor. */
export const S = { shape: 1, rule: 2, person: 3, result: 4, answer: 5, standing: 6, ledger: 7, limits: 8 } as const;
/** The film's time (beats, timeline.ts) as stops: 0 is the opening, 1 the argument check … 8 the limits, 9 the end. */
export const stopAt = stopClock(STAND_CHAPTERS.map(startOf), T.end);

/** The gate: an arch in front of the weather station, facing the floor. Every call passes it before the tool runs. */
export const GATE = { x: TOOL.x, z: TOOL.z + 2.05, half: 1.75, high: 3.5 } as const;
/** Your app's checks stand where How it works puts your app's plan. */
export const APP = { x: X.app, z: BOARD.z, w: 6.4, h: 6.2 } as const;
/** The ledger card stands right of the record, past the agent, in front of the gate (no call passes it at that stop). */
export const LEDGER = { x: X.record + BOARD.w / 2 + 5.3, z: GATE.z + 1.0 } as const;

type Spot = readonly [x: number, z: number];
const FRONT = 0.75;
const stay = (from: number, to: number, [x, z]: Spot) => [[from, x, z], [to, x, z]] as const;
/** The agent carries each call to the gate, then stands by the record for the answer and what follows. */
const AT_GATE: Spot = [GATE.x - GATE.half - 1.3, GATE.z + 0.9];
const REST: Spot = [X.record + BOARD.w / 2 + 1.0, FRONT];
const AGENT = [...stay(0, 0.96, REST), ...stay(1.18, 4.86, AT_GATE), ...stay(5.1, 10, REST)];
export const agentAt = (p: number) => through(AGENT, p, 1);
export const agentZ = (p: number) => through(AGENT, p, 2);
export const personAt = () => X.you;

type Key = readonly [p: number, x: number, wide: number, tall?: number, z?: number, lift?: number];
/** Looking into the ring: a little further back, and a little more from above, so the gate and the station show. */
const IN = [-1.6, 0.26] as const;
/**
 * Where the camera looks: when, the middle, how much of the floor is to be seen across, how high (10.6 when not said),
 * how far back, and how much from above. Each call stop looks at the gate, then at the record; then the result, the
 * answer, the standing and the ledger in turn. On a phone it follows what moves.
 */
const WIDE: readonly Key[] = [
  [0, -3, 37, 10.6, -1.6, 0.3], [0.9, -3, 37, 10.6, -1.6, 0.3],
  [1.08, 10.4, 17, 10.6, ...IN], [1.56, 10.4, 17, 10.6, ...IN], [1.7, 0.4, 22, 10.6, -1], [1.96, 0.4, 22, 10.6, -1],
  [2.08, 10.4, 17, 10.6, ...IN], [2.5, 10.4, 17, 10.6, ...IN], [2.64, 0.4, 22, 10.6, -1], [2.96, 0.4, 22, 10.6, -1],
  [3.08, 10.4, 17, 10.6, ...IN], [3.34, 10.4, 17, 10.6, ...IN], [3.5, -7.4, 22, 10.6, -1], [3.96, -7.4, 22, 10.6, -1],
  [4.08, 10.4, 17, 10.6, ...IN], [4.42, 10.4, 17, 10.6, ...IN], [4.58, 0.4, 22, 10.6, -1], [4.96, 0.4, 22, 10.6, -1],
  [5.08, 11.6, 17, 10.6, ...IN], [5.3, 11.6, 17, 10.6, ...IN], [5.46, -16.6, 16, 10.6, -1], [5.66, -16.6, 16, 10.6, -1],
  [5.8, -10.4, 25, 10.6, -1], [5.96, -10.4, 25, 10.6, -1],
  [6.1, -5, 17], [6.96, -5, 17],
  [7.1, -0.4, 23, 10.6, -1], [7.96, -0.4, 23, 10.6, -1],
  [8.12, -2.8, 42, 10.6, -1.2, 0.3], [9.05, -2.8, 42, 10.6, -1.2, 0.3],
];
const NARROW: readonly Key[] = [
  [0, -3, 33, 10.6, -1.6, 0.3], [0.92, -3, 33, 10.6, -1.6, 0.3],
  [1.08, 10, 10.5, 8.4, ...IN], [1.56, 10, 10.5, 8.4, ...IN], [1.7, -1.2, 14], [1.96, -1.2, 14],
  [2.08, 10, 10.5, 8.4, ...IN], [2.5, 10, 10.5, 8.4, ...IN], [2.64, -1.2, 14], [2.96, -1.2, 14],
  [3.08, 10, 10.5, 8.4, ...IN], [3.34, 10, 10.5, 8.4, ...IN], [3.5, -8.8, 14], [3.96, -8.8, 14],
  [4.08, 10, 10.5, 8.4, ...IN], [4.42, 10, 10.5, 8.4, ...IN], [4.58, -1.2, 14], [4.96, -1.2, 14],
  [5.08, 11.2, 11, 8.4, ...IN], [5.3, 11.2, 11, 8.4, ...IN], [5.46, -16.4, 10.5], [5.7, -16.4, 10.5], [5.78, -2.6, 14], [5.96, -2.6, 14],
  [6.1, -5, 13], [6.96, -5, 13],
  [7.1, 5.6, 10], [7.96, 5.6, 10],
  [8.1, -2.8, 36, 10.6, -1.2, 0.3], [9.05, -2.8, 36, 10.6, -1.2, 0.3],
];
const full = (keys: readonly Key[]) => keys.map(([at, x, across, tall = 10.6, z = 0, lift = 0.2]) => [at, x, across, tall, z, lift]);
const KEYS = { wide: full(WIDE), narrow: full(NARROW) };
export const lookAt = (p: number, narrow: boolean) => {
  const keys = narrow ? KEYS.narrow : KEYS.wide;
  return { x: through(keys, p, 1), wide: through(keys, p, 2), tall: through(keys, p, 3), z: through(keys, p, 4), lift: through(keys, p, 5) };
};

/** The model's place in the ring, where its words appear. */
export const MOUTH = { x: X.model, y: 5.45, z: RING.z + 1.0 } as const;
