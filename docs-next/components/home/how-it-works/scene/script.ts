/**
 * When everything happens in the film, on the cursor `p` (0 the opening, chapter k from k to k + 1), where the
 * postman walks, and where the camera looks. Every moment is a pure function of `p`, so the film can go backwards and
 * a still frame is just a moment. No value about a run is written here: those all come from runs.json.
 */
import { HOW_CHAPTERS, T, startOf } from '../timeline';
import type { HowRun, RecordEntry, RunId } from '../types';
import { stopClock } from './math';
import type { Mark } from './palette';
import { AT_BRAIN, AT_CHECK, AT_LAPTOP, AT_TOOL, HOME, type FrameName, type Seat } from './set';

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

export const stopAt = stopClock(HOW_CHAPTERS.map(startOf), T.end);

/** The beats, on the cursor. */
export const B = {
  /* the desk: the question types itself, Enter goes down */
  type: [0.12, 0.82],
  enter: [1.0, 1.025, 1.06, 1.1],
  /* the light: a bar leaves the screen, opens a ring on the table, a curtain of light shimmers up from it */
  beam: [1.05, 1.2],
  pool: [1.16, 1.3],
  curtain: [1.22, 1.27, 1.4, 1.52],
  /* the cast jumps in and settles on the ring */
  jumpBrain: [1.3, 1.46],
  jumpTools: [1.36, 1.56],
  jumpPostman: [1.5, 1.66],
  plates: [1.6, 1.68, 1.94, 2.0],
  salute: [1.68, 1.74, 1.9, 1.98],
  /* your question: from the screen into the postman's hand; to the brain with what the model sees on its tag */
  askIn: [2.03, 2.1],
  pickAsk: [2.08, 2.13],
  handAsk: [2.8, 2.88],
  work1: [2.86, 2.9, 3.0, 3.06],
  /* the model asks for a tool: only words, which the postman takes as a parcel to the tool */
  request: [3.04, 3.1, 3.3, 3.36],
  pickRequest: [3.26, 3.32],
  handTool: [3.56, 3.62],
  toolWork: [3.66, 3.7, 3.86, 3.9],
  result: [3.88, 3.94],
  /* the tool's answer: taken back to the brain */
  takeResult: [4.02, 4.07],
  handResult: [4.42, 4.47],
  work2: [4.6, 4.66, 4.92, 4.98],
  /* the model's answer */
  answer: [5.0, 5.08, 5.26, 5.32],
  pickAnswer: [5.26, 5.32],
  /* the check: her flight, and the standing */
  fairy: [6.6, 6.66, 6.9, 6.97],
  ticks: [6.67, 6.84],
  standing: [6.86, 6.92],
  standingOut: [6.12, 6.2],
} as const;

/**
 * When the steps run their lines: a window in which each line rises over the postman as it is written, and the commit,
 * when they fly to the glass. The tool's step has two windows when the run shows which lines came before the tool ran
 * (at the drop-off) and which after (on the way back); without that, all its lines rise across the whole step.
 */
const SEED = { from: 2.15, to: 2.25, commit: 2.29 } as const;
const TOOL = { before: [3.6, 3.65], after: [4.1, 4.34], commit: B.handResult[1] } as const;
/** Steps after the model answered (the answer checks and each field decision), in turn. */
const LATER = { from: 6.03, to: 6.58 } as const;
/** How long a line flies, and how far apart the lines of one commit leave. */
export const FLIGHT = 0.12;
const APART = 0.035;

export interface Moment {
  /** When it rises over the postman, when its step commits, and when it lands on the glass. */
  readonly up: number;
  readonly commit: number;
  readonly land: number;
  /** Its step: lines of one step stand together in the air. */
  readonly step: string;
}

/** Lines `n` at evenly spaced moments across `[a, b]`. */
const across = (a: number, b: number, n: number, i: number) => a + ((b - a) * (i + 0.5)) / Math.max(1, n);

/** When each line of the record rises and lands, from its step (stage, commit) and, in the tool's step, its order. */
export function schedule(entries: readonly RecordEntry[]): Moment[] {
  const stepOf = (e: RecordEntry) => `${e.log}:${e.runtimeStageId}`;
  const steps = [...new Set(entries.map(stepOf))];
  const later = steps.filter((step) => !entries.some((e) => stepOf(e) === step && (e.stage === 'seed' || e.stage === 'tool-calls')));
  /* the later steps share their window by how many lines each writes */
  const weight = (step: string) => entries.filter((e) => stepOf(e) === step).length + 2;
  const total = later.reduce((n, step) => n + weight(step), 0);
  return entries.map((entry) => {
    const step = stepOf(entry);
    const mates = entries.filter((e) => stepOf(e) === step);
    const k = mates.indexOf(entry);
    const at = (up: number, commit: number) => ({ up, commit, land: commit + k * APART + FLIGHT, step });
    if (entry.stage === 'seed') return at(across(SEED.from, SEED.to, mates.length, k), SEED.commit);
    if (entry.stage === 'tool-calls') {
      const ordered = mates.every((e) => e.order);
      const [a, b] = !ordered ? [TOOL.before[0], TOOL.after[1]] : entry.order === 'before-tool' ? TOOL.before : TOOL.after;
      const group = ordered ? mates.filter((e) => e.order === entry.order) : mates;
      return at(across(a, b, group.length, group.indexOf(entry)), TOOL.commit);
    }
    const before = later.slice(0, later.indexOf(step)).reduce((n, s) => n + weight(s), 0);
    const [from, share] = [LATER.from + ((LATER.to - LATER.from) * before) / total, ((LATER.to - LATER.from) * weight(step)) / total];
    return at(across(from, from + share * 0.4, mates.length, k), from + share * 0.45);
  });
}

/** The commits of a run, on the cursor: when the postman's staged lines leave for the glass. */
export const commitsOf = (moments: readonly Moment[]) => [...new Set(moments.map((m) => m.commit))];

/** Whether the app turned answer checking on in this run: it declared a plan, and the record holds the checks. */
export const checking = (run: HowRun) => run.plan !== undefined;

/**
 * The lines the check ticks, and what each tick says: each answer-check row of the record, with the outcome it holds.
 * Only when checking is on; a row without a decided outcome gets no tick.
 */
export function ticksOf(run: HowRun): (({ readonly at: number; readonly mark: Mark }) | undefined)[] {
  if (!checking(run)) return run.entries.map(() => undefined);
  const decided = (e: RecordEntry) => e.key === 'answerValidation' && e.from !== 'framework' && ['checked-pass', 'checked-fail'].includes(e.fields.find(([k]) => k === 'disposition')?.[1] ?? '');
  const rows = run.entries.filter(decided);
  return run.entries.map((e) => {
    const i = rows.indexOf(e);
    if (i < 0) return undefined;
    const pass = e.fields.find(([k]) => k === 'disposition')?.[1] === 'checked-pass';
    return { at: across(B.ticks[0], B.ticks[1], rows.length, i), mark: pass ? 'pass' : 'fail' };
  });
}

/** What happens to the model's answer: it goes out as written (a–c), is held back until the checks pass (d), or is withheld (e). */
export type Fate = 'out' | 'held' | 'withheld';
export const fateOf = (run: HowRun): Fate => (!run.answer.heldBack ? 'out' : run.withheld ? 'withheld' : 'held');

/** When what the caller gets back reaches the laptop. */
export const deliveredAt = (fate: Fate) => (fate === 'out' ? 5.78 : 7.26);

/** The postman's way through the film, `[p, x, z, turn]`: home, the brain, the tool, back, and to you. */
export function routeOf(fate: Fate): readonly (readonly [number, ...Seat])[] {
  const keys: [number, ...Seat][] = [
    [0, ...HOME],
    [2.5, ...HOME],
    [2.8, ...AT_BRAIN],
    [3.34, ...AT_BRAIN],
    [3.56, ...AT_TOOL],
    [4.1, ...AT_TOOL],
    [4.42, ...AT_BRAIN],
    [5.36, ...AT_BRAIN],
  ];
  /* once he has delivered, he waits by your app: off the record's shot, never half in it */
  if (fate === 'out') keys.push([5.74, ...AT_LAPTOP]);
  else keys.push([5.72, ...AT_CHECK], [6.92, ...AT_CHECK], [7.22, ...AT_LAPTOP]);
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
 * The shots: the laptop under the title, the whole stage as the light opens it and the cast jumps in, then the
 * postman in a medium shot on every trip (a phone goes closer), the whole table each time a step's lines fly to the
 * glass, the record for the check, and the laptop again.
 */
export function shotsOf(fate: Fate, tall: boolean, commits: readonly number[]): readonly ShotKey[] {
  const him: FrameName = tall ? 'near' : 'him';
  const record: FrameName = tall ? 'lines' : 'record';
  const shots: ShotKey[] = [
    key(0, 'desk', 0.5, 0.34),
    key(0.95, 'desk', 0.36, 0.28),
    key(1.07, 'desk', 0.32, 0.27),
    key(1.22, 'stage', 0.04, 0.3),
    key(1.62, 'stage', 0.0, 0.28),
    key(1.86, him, 0.16, 0.22),
    key(2.2, him, 0.14, 0.22),
  ];
  /* each commit: on him while the lines are written, out to him and the glass while they fly, and back to him */
  const flights = commits.filter((c) => c < LATER.from);
  for (const c of flights) shots.push(key(c, him, 0.12, 0.22), key(c + 0.06, 'flight', 0.02, 0.24), key(c + FLIGHT + 0.06, 'flight', 0.02, 0.24), key(c + FLIGHT + 0.2, him, 0.12, 0.22));
  shots.push(key(3.3, him, 0.1, 0.22), key(4.36, him, -0.08, 0.22));
  shots.push(key(5.0, him, 0.06, 0.22), key(5.34, him, 0.1, 0.22));
  if (fate === 'out') {
    shots.push(key(5.7, him, 0.24, 0.24), key(5.86, 'desk', 0.3, 0.26), key(6.02, 'desk', 0.3, 0.26), key(6.16, record, -0.26, 0.15), key(6.95, record, -0.2, 0.14));
  } else {
    shots.push(key(5.7, him, -0.1, 0.22), key(5.96, record, -0.28, 0.16), key(6.9, record, -0.2, 0.14), key(7.1, him, 0.1, 0.22), key(7.24, 'desk', 0.3, 0.26));
  }
  /* the end: the whole table; a phone holds the whole record and its standing instead */
  shots.push(tall ? key(7.4, 'record', -0.2, 0.14) : key(7.4, 'desk', 0.34, 0.24), tall ? key(10, 'record', -0.16, 0.14) : key(10, 'desk', 0.42, 0.27));
  return shots.sort((a, b) => a.at - b.at);
}

/** The two keys `p` is between, and how far along. */
export function shotAt(shots: readonly ShotKey[], p: number): { from: ShotKey; to: ShotKey; k: number } {
  let i = shots.findIndex((s) => s.at > p);
  if (i < 0) i = shots.length - 1;
  const from = shots[Math.max(0, i - 1)]!;
  const to = shots[i]!;
  return { from, to, k: from === to ? 1 : Math.min(1, Math.max(0, (p - from.at) / (to.at - from.at))) };
}
