/**
 * When everything happens in the film, on the cursor `p` (0 the opening, chapter k from k to k + 1), where the
 * framework walks, and where the camera looks. Every moment is a pure function of `p`, so the film can go backwards
 * and a still frame is just a moment. No value about a run is written here: those all come from runs.json.
 */
import { HOW_CHAPTERS, T, startOf } from '../timeline';
import type { HowRun, RecordEntry, RunId } from '../types';
import { WRITE } from './record';
import { AT_MODEL, HOME, type FrameName, type Spot } from './set';
import { span, stopClock, through, win } from './math';

export interface HowLabels {
  readonly run: RunId;
  readonly data: HowRun;
}

/** How a standing is coloured on the clay set of How it stands, which reads it from here. */
export const STANDING_INK: Readonly<Record<string, string>> = {
  known: '#0f8a4c',
  consistent: '#2563eb',
  ask: '#2563eb',
  'not-sure': '#b45309',
  'not-assessed': '#55556a',
};

/** The stops, numbered as the rail numbers them. */
export const S = { ask: 1, context: 2, model: 3, tool: 4, answer: 5, plan: 6, check: 7, account: 8, limits: 9 } as const;
export const stopAt = stopClock(HOW_CHAPTERS.map(startOf), T.end);

/** The beats, on the cursor. */
export const B = {
  /* the desk: the question types itself, Enter goes down */
  type: [0.12, 0.82],
  enter: [1.0, 1.025, 1.06, 1.1],
  /* the light: a bar leaves the screen, crosses the table, opens a pool, and the set climbs out of it */
  beam: [1.05, 1.24],
  pool: [1.17, 1.28],
  rise: [1.24, 1.46],
  /* your question arrives from the laptop and the framework takes it */
  askIn: [1.44, 1.54],
  askTaken: [1.64, 1.71],
  /* call 1: the framework puts together what the model sees and takes it over */
  packet1: [2.04, 2.14, 2.86, 2.96],
  think1: [2.5, 2.6, 3.0, 3.08],
  /* the model asks for a tool; the framework takes the request as a parcel to the tool */
  request: [3.08, 3.16, 3.42, 3.5],
  callParcel: [3.44, 3.52],
  handIn: [4.08, 4.18],
  wake: [3.92, 4.04, 4.9, 5.02],
  work: [4.18, 4.32],
  resultParcel: [4.3, 4.38],
  resultTaken: [4.44, 4.52],
  /* call 2: back to the model with the answer inside what it sees */
  packet2: [5.3, 5.38, 5.6, 5.68],
  intoPacket: [5.3, 5.38],
  think2: [5.42, 5.48, 5.6, 5.64],
  answer: [5.62, 5.7],
  outNow: [5.84, 5.98],
  heldTag: [5.74, 5.8],
  /* your app's plan */
  plan: [6.04, 6.14, 6.94, 7.04],
  /* the check */
  dim: [7.02, 7.08],
  scan: [7.06, 7.3],
  lit: [7.3, 7.36],
  standing: [7.34, 7.44],
  outAfterCheck: [7.5, 7.64],
  withheldTag: [7.5, 7.56],
  /* back at the laptop */
  away: [7.98, 8.14],
} as const;

/** When each line of the record is written: at its stage's commit, in write order. */
export function landings(entries: readonly RecordEntry[]): number[] {
  const seen = new Map<string, number>();
  return entries.map((entry) => {
    const group = entry.log === 'final' ? 'final' : entry.stage;
    const k = seen.get(group) ?? 0;
    seen.set(group, k + 1);
    if (group === 'seed') return 1.74 + k * 0.08;
    if (group === 'tool-calls') return 4.54 + k * 0.075;
    if (group === 'sf-route') return 6.24 + k * 0.07;
    if (group === 'final') return 6.62 + k * 0.08;
    return S.check;
  });
}

/** How much the framework's wand is up at `p`: it flicks for every line it writes. */
export const flickAt = (whens: readonly number[], p: number) => Math.max(0, ...whens.map((w) => span(w - 0.035, w - 0.005, w + 0.01, w + WRITE + 0.01, p)));

/** What happens to the model's answer: it goes out as written (a–c), is held back until the checks pass (d), or is withheld (e). */
export type Fate = 'out' | 'held' | 'withheld';
export const fateOf = (run: HowRun): Fate => (!run.answer.heldBack ? 'out' : run.withheld ? 'withheld' : 'held');

/** When what the caller gets back reaches the laptop. */
export const deliveredAt = (fate: Fate) => (fate === 'out' ? B.outNow[1] : fate === 'held' ? B.outAfterCheck[1] : B.withheldTag[1]);

/** The framework's walk: at home, to the model, to the tool, back to the model, home. */
export function walkOf(tool: Spot) {
  const keys: [number, number, number][] = [
    [0, ...HOME],
    [2.18, ...HOME],
    [2.42, ...AT_MODEL],
    [3.6, ...AT_MODEL],
    [3.95, ...tool],
    [5.04, ...tool],
    [5.3, ...AT_MODEL],
    [6.1, ...AT_MODEL],
    [6.32, ...HOME],
  ];
  return (p: number) => {
    const x = through(keys, p, 1);
    const z = through(keys, p, 2);
    const next = [through(keys, p + 0.01, 1), through(keys, p + 0.01, 2)];
    const speed = Math.hypot(next[0]! - x, next[1]! - z) / 0.01;
    return { x, z, moving: Math.min(1, speed * 0.6), heading: Math.atan2(next[0]! - x, next[1]! - z) };
  };
}

/** A shot: what it holds, and from which angle. */
export interface ShotKey {
  readonly at: number;
  readonly frame: FrameName;
  readonly yaw: number;
  readonly pitch: number;
}
const key = (at: number, frame: FrameName, yaw: number, pitch: number): ShotKey => ({ at, frame, yaw, pitch });

/** The shots: the laptop under the title, the light crossing the table, the set, the record beside the plan and then its standing, the laptop again. */
const SHOTS: readonly ShotKey[] = [
  key(0, 'desk', 0.5, 0.34),
  key(0.95, 'desk', 0.36, 0.28),
  key(1.07, 'desk', 0.32, 0.27),
  key(1.2, 'room', 0.06, 0.3),
  key(1.38, 'stage', -0.16, 0.25),
  key(2.0, 'stage', -0.1, 0.23),
  key(3.0, 'stage', 0.02, 0.22),
  key(3.95, 'stage', 0.14, 0.21),
  key(4.95, 'stage', 0.1, 0.21),
  key(5.95, 'stage', -0.04, 0.22),
  key(6.1, 'record', -0.12, 0.14),
  key(6.95, 'record', -0.08, 0.13),
  key(7.08, 'record', 0.06, 0.12),
  key(7.95, 'record', 0.1, 0.12),
  key(8.16, 'desk', 0.34, 0.24),
  key(10, 'desk', 0.42, 0.27),
];

/** The two keys `p` is between, and how far along. */
export function shotAt(p: number): { from: ShotKey; to: ShotKey; k: number } {
  let i = SHOTS.findIndex((s) => s.at > p);
  if (i < 0) i = SHOTS.length - 1;
  const from = SHOTS[Math.max(0, i - 1)]!;
  const to = SHOTS[i]!;
  return { from, to, k: from === to ? 1 : win(from.at, to.at, p) };
}
