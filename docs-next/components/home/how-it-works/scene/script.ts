/**
 * Where everything stands on the How it works floor, and who walks where when. Built the way the vizfootprint site's
 * floor script is (src/home/floor/script.ts): stations on one floor (clay/floor.ts: the model stands in a ring of tools), walks and camera moves as keyed lists, and
 * every moment a pure function of the cursor, so the scene can go backwards. No value about a run is written here:
 * those all come from runs.json.
 */
import { HOW_CHAPTERS, T, startOf } from '../timeline';
import { RING, TOOL, X } from '../../clay/floor';
import { stopClock, through } from '../../clay/math';
import type { HowRun, RecordEntry, RunId } from '../types';

/* The floor itself (where everything stands, its colours) is shared with /how-we-debug: clay/floor.ts. */
export { DAY, LAND, RING, SKY, SOURCE, TOOL, X, isDay, lookOf, onRing, ringSpots, type StationLook } from '../../clay/floor';

export interface HowLabels {
  readonly run: RunId;
  readonly data: HowRun;
}

/** The stops, numbered as the rail numbers them. Stop k runs from k to k + 1 on the scene's cursor. */
export const S = { ask: 1, context: 2, model: 3, tool: 4, answer: 5, plan: 6, check: 7, account: 8, limits: 9 } as const;
const STARTS = HOW_CHAPTERS.map(startOf);
/** The film's time (beats, timeline.ts) as stops: 0 is the opening, 1 You ask … 9 the limits, 10 the end. */
export const stopAt = stopClock(STARTS, T.end);

/** How a standing is coloured on its stamp. */
export const STANDING_INK: Readonly<Record<string, string>> = {
  known: '#0f8a4c',
  consistent: '#2563eb',
  ask: '#2563eb',
  'not-sure': '#b45309',
  'not-assessed': '#55556a',
};

/** When each line of the record lands on the board: its stage's moment in the story, in write order. */
export function landings(entries: readonly RecordEntry[]): number[] {
  const seen = new Map<string, number>();
  return entries.map((entry) => {
    const group = entry.log === 'final' ? 'final' : entry.stage;
    const k = seen.get(group) ?? 0;
    seen.set(group, k + 1);
    if (group === 'seed') return S.ask + 0.3 + k * 0.1;
    if (group === 'tool-calls') return S.tool + 0.62 + k * 0.035;
    if (group === 'sf-route') return S.plan + 0.28 + k * 0.06;
    if (group === 'final') return S.plan + 0.52 + k * 0.06;
    return S.check;
  });
}

/** Where the agent stands to write: just off the board's edge, so it never hides a line. */
export const BESIDE = { left: X.record - 6.5, right: X.record + 6.6 } as const;
type Spot = readonly [x: number, z: number];
const FRONT = 0.75;
const HOME: Spot = [X.record + 8.4, FRONT];
const LEFT: Spot = [BESIDE.left, FRONT];
const RIGHT: Spot = [BESIDE.right, FRONT];
/** In front of the model, inside the ring's open side; in front of the weather station. */
const AT_MODEL: Spot = [X.model - 2.5, RING.z + 2.3];
const AT_TOOL: Spot = [TOOL.x + 0.35, TOOL.z + 1.85];
const stay = (from: number, to: number, [x, z]: Spot) => [[from, x, z], [to, x, z]] as const;
/** The agent's walks: it hears You, writes, carries words to the model, takes the request to the tool, brings the result back and writes it. */
const AGENT = [
  ...stay(0, 1.08, HOME), ...stay(1.26, 2.1, LEFT), ...stay(2.4, 4.05, AT_MODEL), ...stay(4.24, 4.44, AT_TOOL),
  ...stay(4.62, 5.04, RIGHT), ...stay(5.24, 6.02, AT_MODEL), ...stay(6.24, 7.02, LEFT), ...stay(7.14, 10, [LEFT[0] - 0.4, FRONT]),
];
export const agentAt = (p: number) => through(AGENT, p, 1);
export const agentZ = (p: number) => through(AGENT, p, 2);
export const personAt = () => X.you;

/** What happens to the model's answer: it goes out as written (a–c), is held back until the checks pass (d), or is withheld (e). */
export type Fate = 'out' | 'held' | 'withheld';
export const fateOf = (run: HowRun): Fate => (!run.answer.heldBack ? 'out' : run.withheld ? 'withheld' : 'held');

type Key = readonly [p: number, x: number, wide: number, tall?: number, z?: number, lift?: number];
/** Looking into the ring: a little further back, and a little more from above, so the stations behind the model show. */
const IN = [-2.2, 0.3] as const;
/**
 * Where the camera looks: when, the middle, how much of the floor is to be seen across, how high (10.6 when not said:
 * the board and its stamp), how far back, and how much from above. Wide at the opening, then on each one in turn.
 * On a phone it follows what moves.
 */
const WIDE: Readonly<Record<'start' | Fate | 'plan' | 'end', readonly Key[]>> = {
  start: [
    [0, -3, 37, 10.6, -1.6, 0.3], [0.9, -3, 37, 10.6, -1.6, 0.3], [1.12, -10.5, 24], [1.95, -10.5, 24], [2.2, 2, 24, 10.6, -1],
    [2.45, 11.6, 16, 10.6, ...IN], [2.95, 11.6, 16, 10.6, ...IN], [3.08, 12.4, 17, 10.6, ...IN], [3.95, 12.4, 17, 10.6, ...IN],
    [4.12, 0.8, 24, 10.6, -1], [5.02, 0.8, 24, 10.6, -1], [5.2, 12.4, 18, 10.6, ...IN], [5.5, 12.4, 18, 10.6, ...IN],
  ],
  out: [[5.68, -7.5, 24], [6.0, -7.5, 24]],
  held: [[6.0, 12.4, 18, 10.6, ...IN]],
  withheld: [[6.0, 12.4, 18, 10.6, ...IN]],
  plan: [[6.12, -15.1, 16.5], [6.95, -15.1, 16.5], [7.06, -3, 17], [7.38, -3, 17]],
  end: [[7.76, 1.5, 24], [7.98, 1.5, 24], [8.12, -2.5, 40, 10.6, -1.2, 0.3], [9.05, -2.5, 42, 10.6, -1.2, 0.3]],
};
const CHECK_WIDE: Readonly<Record<Fate, readonly Key[]>> = {
  out: [[7.64, 1.5, 24]],
  held: [[7.46, 0, 36, 10.6, -1], [7.64, 0, 36, 10.6, -1]],
  withheld: [[7.46, 12.4, 18, 10.6, ...IN], [7.64, 12.4, 18, 10.6, ...IN]],
};
const NARROW: typeof WIDE = {
  start: [
    [0, -3, 33, 10.6, -1.6, 0.3], [0.92, -3, 33, 10.6, -1.6, 0.3], [1.06, -12, 8.5, 6.5], [1.24, -12, 8.5, 6.5], [1.4, -7.2, 14.6], [2.05, -7.2, 14.6],
    [2.4, 12, 9.5, 7.4, ...IN], [3.95, 12, 9.5, 7.4, ...IN], [4.1, 8.6, 9.5, 7.4, -1], [4.44, 8.6, 9.5, 7.4, -1], [4.62, -3.4, 14], [5.04, -3.4, 14],
    [5.22, 12.6, 11, 7.4, ...IN], [5.5, 12.6, 11, 7.4, ...IN],
  ],
  out: [[5.68, -11.6, 10, 7], [6.04, -11.6, 10, 7]],
  held: [[6.04, 12.6, 11, 7.4, ...IN]],
  withheld: [[6.04, 12.6, 11, 7.4, ...IN]],
  plan: [[6.15, -15.7, 12], [6.95, -15.7, 12], [7.06, -4.4, 12.8], [7.38, -4.4, 12.8]],
  end: [[7.76, -0.6, 19], [7.98, -0.6, 19], [8.1, -2.5, 34, 10.6, -1.2, 0.3], [9.05, -2.5, 36, 10.6, -1.2, 0.3]],
};
const CHECK_NARROW: typeof CHECK_WIDE = {
  out: [[7.64, -0.6, 19]],
  held: [[7.46, -9, 14], [7.64, -9, 14]],
  withheld: [[7.46, 12.6, 11, 7.4, ...IN], [7.64, 12.6, 11, 7.4, ...IN]],
};
const keysFor = (narrow: boolean, fate: Fate) => {
  const [all, check] = narrow ? [NARROW, CHECK_NARROW] : [WIDE, CHECK_WIDE];
  return [...all.start, ...all[fate], ...all.plan, ...check[fate], ...all.end].map(([at, x, across, tall = 10.6, z = 0, lift = 0.2]) => [at, x, across, tall, z, lift]);
};
export const lookAt = (p: number, narrow: boolean, fate: Fate) => {
  const keys = keysFor(narrow, fate);
  return { x: through(keys, p, 1), wide: through(keys, p, 2), tall: through(keys, p, 3), z: through(keys, p, 4), lift: through(keys, p, 5) };
};
