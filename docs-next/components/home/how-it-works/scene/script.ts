/**
 * When everything happens in the film, on the cursor `p` (0 the opening, chapter k from k to k + 1), where the
 * postman walks, and where the camera looks. Every moment is a pure function of `p`, so the film can go backwards and
 * a still frame is just a moment. No value about a run is written here: those all come from runs.json.
 */
import { HOW_CHAPTERS, T, startOf } from '../timeline';
import type { HowRun, RecordEntry, RunId } from '../types';
/* deep kit paths, not the facade: How it stands reads STANDING_INK from here and must not pull the whole kit */
import { shot, type ShotKey } from '../../cinematic/camera/shots';
import type { Mark } from '../../cinematic/look/palette';
import { stopClock } from '../../cinematic/motion/math';
import { FLIGHT, type Moment } from '../../cinematic/record/timing';
import type { Seat } from '../../cinematic/set/place';
import { AT_CHECK, AT_LAPTOP, AT_MODEL, AT_TOOL, HOME, PAST_MODEL, type FrameName } from './places';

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
  jumpModel: [1.3, 1.46],
  jumpTools: [1.36, 1.56],
  jumpPostman: [1.5, 1.66],
  plates: [1.6, 1.68, 1.94, 2.0],
  salute: [1.68, 1.74, 1.9, 1.98],
  /* your question: from the screen into the postman's hand; to the model with what it sees on its tag */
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
  /* the tool's answer: taken back to the model */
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
 * (at the drop-off) and which after (from the pick-up, on the way back); without that, all its lines rise across the
 * whole step.
 */
const SEED = { from: 2.15, to: 2.25, commit: 2.29 } as const;
const TOOL = { before: [3.6, 3.65], after: [B.takeResult[0] + 0.01, 4.3], commit: B.handResult[1] } as const;
/** Steps after the model answered (the answer checks and each field decision), in turn. */
const LATER = { from: 6.03, to: 6.58 } as const;
/** How far apart the lines of one commit leave for the glass (each flies for the kit's FLIGHT). */
const APART = 0.035;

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

/** The postman's way through the film, `[p, x, z, turn]`: home, the model, the tool (passing in front of the model both ways), back, and to you. */
export function routeOf(fate: Fate): readonly (readonly [number, ...Seat])[] {
  const keys: [number, ...Seat][] = [
    [0, ...HOME],
    [2.5, ...HOME],
    [2.8, ...AT_MODEL],
    [3.32, ...AT_MODEL],
    [3.43, ...PAST_MODEL],
    [3.56, ...AT_TOOL],
    [4.1, ...AT_TOOL],
    [4.25, ...PAST_MODEL],
    [4.42, ...AT_MODEL],
    [5.36, ...AT_MODEL],
  ];
  /* once he has delivered, he waits by your app: off the record's shot, never half in it */
  if (fate === 'out') keys.push([5.74, ...AT_LAPTOP]);
  else keys.push([5.72, ...AT_CHECK], [6.92, ...AT_CHECK], [7.22, ...AT_LAPTOP]);
  return keys;
}

const key = (at: number, frame: FrameName, yaw: number, pitch: number) => shot(at, frame, yaw, pitch);

/** From the front right: he stands left of the model and of the tool, facing them, so this angle sees his face. */
const FACE = 0.85;

/** When the last line of a commit lands on the glass. */
const landedBy = (moments: readonly Moment[], commit: number) => Math.max(commit + FLIGHT, ...moments.filter((m) => m.commit === commit).map((m) => m.land));

/** Whether a step's lines are flying to the glass at `p` (a shot follows them in): from the commit until they land. */
export const flying = (moments: readonly Moment[], p: number) => commitsOf(moments).some((c) => c < LATER.from && p >= c && p <= landedBy(moments, c) + 0.03);

/**
 * The shots: the laptop under the title, the whole stage as the light opens it and the cast jumps in, then the
 * postman, his face to the camera, on every trip (a phone goes closer); when a step commits, the camera follows its
 * lines in to the glass, holds while they land, and goes back to him. The record for the check, and the record again
 * at the end, readable.
 */
export function shotsOf(fate: Fate, tall: boolean, moments: readonly Moment[]): readonly ShotKey<FrameName>[] {
  const him: FrameName = tall ? 'near' : 'him';
  const record: FrameName = tall ? 'lines' : 'record';
  const shots: ShotKey<FrameName>[] = [
    key(0, 'desk', 0.5, 0.34),
    key(0.95, 'desk', 0.36, 0.28),
    key(1.07, 'desk', 0.32, 0.27),
    key(1.22, 'stage', 0.04, 0.3),
    key(1.62, 'stage', 0.0, 0.28),
    key(1.86, him, 0.16, 0.22),
    key(2.2, him, 0.2, 0.22),
  ];
  /* each commit: on him while the lines are written, in with them to the glass, held while they land, back to him */
  for (const c of commitsOf(moments).filter((c) => c < LATER.from)) {
    const landed = landedBy(moments, c);
    shots.push(key(c, him, c < 3 ? 0.2 : FACE, 0.22), key(c + FLIGHT, record, -0.22, 0.17), key(landed + 0.03, record, -0.22, 0.17), key(landed + 0.2, him, FACE, 0.2));
  }
  shots.push(key(2.86, him, FACE, 0.2), key(3.3, him, FACE - 0.1, 0.2), key(3.62, him, FACE + 0.1, 0.2), key(4.2, him, FACE, 0.2));
  shots.push(key(5.0, him, FACE - 0.1, 0.2), key(5.34, him, FACE - 0.15, 0.2));
  if (fate === 'out') {
    shots.push(key(5.7, him, 0.24, 0.24), key(5.86, 'desk', 0.3, 0.26), key(6.02, 'desk', 0.3, 0.26), key(6.16, record, -0.26, 0.15), key(6.95, record, -0.2, 0.14));
  } else {
    shots.push(key(5.7, him, -0.1, 0.22), key(5.96, record, -0.28, 0.16), key(6.9, record, -0.2, 0.14), key(7.1, him, 0.1, 0.22), key(7.24, 'desk', 0.3, 0.26));
  }
  /* the end: the record and its standing, close enough to read */
  shots.push(key(7.4, 'record', -0.2, 0.14), key(10, 'record', -0.14, 0.13));
  return shots.sort((a, b) => a.at - b.at);
}
