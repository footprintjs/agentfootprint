/**
 * When everything happens in the film, on the cursor `p` (0 the opening, chapter k from k to k + 1), where the
 * footprint walks, and where the camera looks. Every moment is a pure function of `p`, so the film can go backwards
 * and a still frame is just a moment. No value about a run is written here: those all come from runs.json.
 */
import { HOW_CHAPTERS, T, startOf } from '../timeline';
import type { HowRun, RecordEntry, RunId } from '../types';
import { WRITE } from './record';
import { AT_BRAIN, AT_CHECK, AT_TOOL, HOME, type FrameName } from './set';
import { stopClock, win } from './math';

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
  /* your question leaves the screen and the footprint takes it as a parcel */
  askIn: [1.48, 1.57],
  pickAsk: [1.55, 1.6],
  /* the names on the set, while the cast is introduced */
  plates: [1.46, 1.56, 2.9, 3.0],
  /* call 1: the footprint gathers what the model gets, and hands it over */
  gather1: [2.04, 2.1, 2.66, 2.74],
  rows1: [2.12, 2.52],
  hand1: [2.6, 2.74],
  work1: [2.7, 2.78, 3.0, 3.08],
  /* the model asks for a tool: only words, which the footprint takes as a parcel */
  request: [3.04, 3.12, 3.28, 3.34],
  pickRequest: [3.27, 3.33],
  /* the tool whose turn it is slides up to the brain; the footprint brings it the call */
  toolGo: [3.3, 3.85],
  handTool: [4.02, 4.12],
  toolWork: [4.1, 4.18, 4.36, 4.42],
  result: [4.38, 4.46],
  takeResult: [4.46, 4.52],
  toolBack: [4.84, 5.36],
  /* call 2: the same again, with the tool's answer in the conversation */
  gather2: [5.1, 5.14, 5.36, 5.42],
  rows2: [5.15, 5.31],
  hand2: [5.32, 5.42],
  work2: [5.4, 5.46, 5.58, 5.64],
  answer: [5.58, 5.66],
  pickAnswer: [5.68, 5.74],
  /* your app's plan */
  plan: [6.04, 6.14, 6.94, 7.04],
  /* the check */
  dim: [7.02, 7.08],
  scan: [7.06, 7.3],
  lit: [7.3, 7.36],
  standing: [7.34, 7.44],
  withheldTag: [7.4, 7.46],
  /* back at the laptop */
  away: [7.98, 8.14],
} as const;

/** When the footprint takes a step that writes the record, a little before the first line it writes. */
export const STAMP_LEAD = 0.035;

/**
 * When each line of the record is written: at the step where its stage commits, all of a stage's lines together, a
 * moment apart. Each decision of the Final step is its own stage, so its own step.
 */
export function landings(entries: readonly RecordEntry[]): number[] {
  const seen = new Map<string, number>();
  const finals: string[] = [];
  return entries.map((entry) => {
    const k = seen.get(entry.stage) ?? 0;
    seen.set(entry.stage, k + 1);
    if (entry.log === 'final') {
      if (!finals.includes(entry.stage)) finals.push(entry.stage);
      return 6.66 + finals.indexOf(entry.stage) * 0.12 + k * 0.05;
    }
    if (entry.stage === 'seed') return 1.665 + k * 0.06;
    if (entry.stage === 'tool-calls') return 4.585 + k * 0.045;
    if (entry.stage === 'sf-route') return 6.24 + k * 0.06;
    return B.plan[1];
  });
}

/** The steps that write: one per stage, just before its first line. */
export function stampsOf(entries: readonly RecordEntry[], whens: readonly number[]): { readonly p: number; readonly lines: readonly number[] }[] {
  const groups = new Map<string, number[]>();
  entries.forEach((entry, i) => groups.set(entry.stage, [...(groups.get(entry.stage) ?? []), i]));
  return [...groups.values()].map((lines) => ({ p: Math.min(...lines.map((i) => whens[i]!)) - STAMP_LEAD, lines })).sort((a, b) => a.p - b.p);
}

/** How far a line's thread has run out from its print. */
export const threadRun = (when: number, p: number) => win(when - STAMP_LEAD, when, p);
export { WRITE };

/** What happens to the model's answer: it goes out as written (a–c), is held back until the checks pass (d), or is withheld (e). */
export type Fate = 'out' | 'held' | 'withheld';
export const fateOf = (run: HowRun): Fate => (!run.answer.heldBack ? 'out' : run.withheld ? 'withheld' : 'held');

/** When what the caller gets back reaches the laptop. */
export const deliveredAt = (fate: Fate) => (fate === 'out' ? 5.97 : 7.86);

/** The footprint's way through the film: by the laptop, to the brain, to the tool, back, and home with the answer. */
export function routeOf(fate: Fate): readonly (readonly [number, number, number])[] {
  const keys: [number, number, number][] = [
    [0, ...HOME],
    [1.74, ...HOME],
    [2.0, ...AT_BRAIN],
    [3.55, ...AT_BRAIN],
    [3.95, ...AT_TOOL],
    [4.82, ...AT_TOOL],
    [5.08, ...AT_BRAIN],
    [5.77, ...AT_BRAIN],
  ];
  if (fate === 'out') keys.push([5.97, ...HOME]);
  else keys.push([6.12, ...AT_CHECK], [7.46, ...AT_CHECK], [7.86, ...HOME]);
  return keys;
}

/** A shot: what it holds, and from which angle. */
export interface ShotKey {
  readonly at: number;
  readonly frame: FrameName;
  readonly yaw: number;
  readonly pitch: number;
}
const key = (at: number, frame: FrameName, yaw: number, pitch: number): ShotKey => ({ at, frame, yaw, pitch });

/**
 * The shots on a wide screen: the laptop under the title, the light crossing the table, the question taken at the
 * laptop, each line written with the record in view, the cast at work, the record beside the plan and its standing,
 * and the laptop again.
 */
const WIDE: readonly ShotKey[] = [
  key(0, 'desk', 0.5, 0.34),
  key(0.95, 'desk', 0.36, 0.28),
  key(1.07, 'desk', 0.32, 0.27),
  key(1.2, 'table', 0.06, 0.3),
  key(1.42, 'table', 0.0, 0.27),
  key(1.52, 'pick', 0.14, 0.25),
  key(1.6, 'pick', 0.12, 0.25),
  key(1.67, 'write', 0.0, 0.23),
  key(1.82, 'write', -0.02, 0.23),
  key(1.98, 'cast', -0.04, 0.27),
  key(2.95, 'cast', 0.04, 0.26),
  key(3.25, 'tool', 0.14, 0.25),
  key(4.45, 'tool', 0.1, 0.25),
  key(4.56, 'write', 0.0, 0.22),
  key(4.86, 'write', 0.02, 0.22),
  key(5.05, 'cast', -0.02, 0.26),
  key(5.72, 'cast', 0.02, 0.26),
  key(5.9, 'table', 0.0, 0.25),
  key(6.1, 'record', -0.3, 0.15),
  key(6.95, 'record', -0.26, 0.14),
  key(7.08, 'record', -0.2, 0.13),
  key(7.42, 'record', -0.18, 0.13),
  key(7.62, 'table', 0.04, 0.24),
  key(7.95, 'table', 0.06, 0.24),
  key(8.16, 'desk', 0.34, 0.24),
  key(10, 'desk', 0.42, 0.27),
];

/** A phone's own shots: closer, one thing at a time, so the laptop, the cast and the record's lines stay readable. */
const TALL: readonly ShotKey[] = [
  key(0, 'desk', 0.5, 0.34),
  key(0.95, 'desk', 0.36, 0.28),
  key(1.07, 'desk', 0.32, 0.27),
  key(1.2, 'table', 0.06, 0.32),
  key(1.42, 'table', 0.0, 0.3),
  key(1.5, 'home', 0.22, 0.26),
  key(1.6, 'home', 0.2, 0.26),
  key(1.67, 'lines', -0.3, 0.12),
  key(1.84, 'lines', -0.28, 0.12),
  key(1.98, 'brain', 0.0, 0.26),
  key(2.95, 'brain', 0.06, 0.26),
  key(3.25, 'spot', 0.16, 0.25),
  key(4.45, 'spot', 0.12, 0.25),
  key(4.56, 'lines', -0.3, 0.12),
  key(4.88, 'lines', -0.28, 0.12),
  key(5.02, 'brain', 0.0, 0.26),
  key(5.74, 'brain', 0.04, 0.26),
  key(5.9, 'table', 0.0, 0.3),
  key(6.1, 'record', -0.32, 0.15),
  key(7.42, 'record', -0.24, 0.14),
  key(7.62, 'table', 0.04, 0.3),
  key(7.95, 'table', 0.06, 0.3),
  key(8.16, 'desk', 0.34, 0.24),
  key(10, 'desk', 0.42, 0.27),
];

/** The two keys `p` is between, and how far along. */
export function shotAt(p: number, tall: boolean): { from: ShotKey; to: ShotKey; k: number } {
  const shots = tall ? TALL : WIDE;
  let i = shots.findIndex((s) => s.at > p);
  if (i < 0) i = shots.length - 1;
  const from = shots[Math.max(0, i - 1)]!;
  const to = shots[i]!;
  return { from, to, k: from === to ? 1 : win(from.at, to.at, p) };
}
