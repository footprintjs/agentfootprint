/**
 * When everything happens in the film, on the cursor `p` (0 the opening, chapter k from k to k + 1), where the
 * postman walks, and where the camera looks. Every moment is a pure function of `p`, so the film can go backwards and
 * a still frame is just a moment. No value about a run is written here: those all come from runs.json.
 */
import { HOW_CHAPTERS, T, startOf } from '../timeline';
import type { HowRun, RecordEntry, RunId } from '../types';
/* deep kit paths, not the facade: How it stands reads STANDING_INK from here and must not pull the whole kit */
import { shot, type ShotKey } from '../../cinematic/camera/shots';
import { stopClock } from '../../cinematic/motion/math';
import { FLIGHT, type Moment } from '../../cinematic/record/timing';
import type { Tick } from '../../cinematic/record/ledgerView';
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
  /* the check: she comes up under the record's header, reads its lines, and the standing shows */
  fairy: [6.6, 6.66, 6.9, 6.97],
  ticks: [6.67, 6.84],
  standing: [6.86, 6.92],
  standingOut: [6.12, 6.2],
} as const;

/**
 * When the steps write their lines: a window in which each line is written (the postman writes; it shows on the header
 * as `pending`), and the commit, when the step's lines are committed and turn `written` on the header as their light
 * reaches it. The tool's step has two windows when the run shows which lines came before the tool ran (at the
 * drop-off) and which after (from the pick-up, while he carries the answer back); its commit is the hand-over to the
 * model. Without the order, all its lines are written across the whole step.
 */
const SEED = { from: 2.15, to: 2.25, commit: 2.29 } as const;
const TOOL = { before: [3.6, 3.65], after: [B.takeResult[0] + 0.01, 4.3], commit: B.handResult[1] } as const;
/**
 * The model's replies, as the call stage commits them when its call ends: the call it asks for is written as the model
 * shows it and committed as it hands the request over; its answer the same, at the answer's hand-over.
 */
const CALL = {
  request: { up: B.request[1], commit: B.pickRequest[0] },
  answer: { up: B.answer[1], commit: B.pickAnswer[0] },
} as const;
/** Steps after the model answered (the answer checks and each field decision), in turn. */
const LATER = { from: 6.03, to: 6.58 } as const;
/** How far apart the lines of one commit reach the header (each light travels for the kit's FLIGHT). */
const APART = 0.035;

/** Lines `n` at evenly spaced moments across `[a, b]`. */
const across = (a: number, b: number, n: number, i: number) => a + ((b - a) * (i + 0.5)) / Math.max(1, n);

/** When each line of the record is written and turns written on the header, from its step (stage, commit) and, in the tool's step, its order. */
export function schedule(entries: readonly RecordEntry[]): Moment[] {
  const stepOf = (e: RecordEntry) => `${e.log}:${e.runtimeStageId}`;
  const steps = [...new Set(entries.map(stepOf))];
  const own = (e: RecordEntry) => e.stage === 'seed' || e.stage === 'tool-calls' || e.stage === 'call-llm';
  const later = steps.filter((step) => !entries.some((e) => stepOf(e) === step && own(e)));
  /* the later steps share their window by how many lines each writes */
  const weight = (step: string) => entries.filter((e) => stepOf(e) === step).length + 2;
  const total = later.reduce((n, step) => n + weight(step), 0);
  return entries.map((entry) => {
    const step = stepOf(entry);
    const mates = entries.filter((e) => stepOf(e) === step);
    const k = mates.indexOf(entry);
    const at = (up: number, commit: number) => ({ up, commit, land: commit + k * APART + FLIGHT, step });
    if (entry.stage === 'seed') return at(across(SEED.from, SEED.to, mates.length, k), SEED.commit);
    if (entry.stage === 'call-llm') {
      /* a call that asked for tools is the request; one that only wrote words is the answer */
      const { up, commit } = mates.some((e) => e.key === 'llmLatestToolCalls') ? CALL.request : CALL.answer;
      return at(up, commit);
    }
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

/** The commits of a run, on the cursor: when the postman's staged lines are committed. */
export const commitsOf = (moments: readonly Moment[]) => [...new Set(moments.map((m) => m.commit))];

/** Whether the app turned answer checking on in this run: it declared a plan, and the record holds the checks. */
export const checking = (run: HowRun) => run.plan !== undefined;

/**
 * The lines the check ticks, and what each tick says: each answer-check row of the record, with the outcome it holds.
 * Only when checking is on; a row without a decided outcome gets no tick.
 */
export function ticksOf(run: HowRun): (Tick | undefined)[] {
  if (!checking(run)) return run.entries.map(() => undefined);
  const decided = (e: RecordEntry) => e.read && e.key === 'answerValidation' && e.from !== 'framework' && ['checked-pass', 'checked-fail'].includes(e.fields.find(([k]) => k === 'disposition')?.[1] ?? '');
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
  /* once he has delivered, he waits by your app; an answer held back waits with him while the check reads */
  if (fate === 'out') keys.push([5.74, ...AT_LAPTOP]);
  else keys.push([5.72, ...AT_CHECK], [6.92, ...AT_CHECK], [7.22, ...AT_LAPTOP]);
  return keys;
}

const key = (at: number, frame: FrameName, yaw: number, pitch: number) => shot(at, frame, yaw, pitch);

/** From the front right: he stands left of the model and of the tool, facing them, so this angle sees his face. */
const FACE = 0.85;

/** When the light of line `i` leaves the postman for the header: its step's commit, in the step's order. */
export const linkOf = (m: Moment) => [m.land - FLIGHT, m.land] as const;

/**
 * The shots: the laptop under the title, the whole stage as the light opens it and the cast jumps in, then the
 * postman, his face to the camera, on every trip (a phone goes closer). The camera never goes to the record: it is the
 * header, always on screen, and each line's light rises to it from him. The stage while the check reads the header,
 * and the stage again at the end, under the whole record and its standing.
 */
export function shotsOf(fate: Fate, tall: boolean): readonly ShotKey<FrameName>[] {
  const him: FrameName = tall ? 'near' : 'him';
  const shots: ShotKey<FrameName>[] = [
    key(0, 'desk', 0.5, 0.34),
    key(0.95, 'desk', 0.36, 0.28),
    key(1.07, 'desk', 0.32, 0.27),
    key(1.22, 'stage', 0.04, 0.3),
    key(1.62, 'stage', 0.0, 0.28),
    key(1.86, him, 0.16, 0.22),
    key(2.2, him, 0.2, 0.22),
  ];
  shots.push(key(2.5, him, 0.5, 0.21), key(2.86, him, FACE, 0.2), key(3.3, him, FACE - 0.1, 0.2), key(3.62, him, FACE + 0.1, 0.2), key(4.2, him, FACE, 0.2));
  shots.push(key(5.0, him, FACE - 0.1, 0.2), key(5.34, him, FACE - 0.15, 0.2));
  if (fate === 'out') {
    shots.push(key(5.7, him, 0.24, 0.24), key(5.86, 'desk', 0.3, 0.26), key(6.02, 'desk', 0.3, 0.26), key(6.16, 'stage', 0.06, 0.3), key(6.95, 'stage', 0.04, 0.3));
  } else {
    shots.push(key(5.7, him, 0.3, 0.22), key(5.96, 'stage', 0.06, 0.3), key(6.9, 'stage', 0.04, 0.3), key(7.1, him, 0.2, 0.22), key(7.24, 'desk', 0.3, 0.26));
  }
  /* the end: the stage under the whole record and its standing */
  shots.push(key(7.42, 'stage', 0.04, 0.3), key(10, 'stage', 0.0, 0.32));
  return shots.sort((a, b) => a.at - b.at);
}
