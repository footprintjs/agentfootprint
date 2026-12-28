/**
 * missingSignInCheckpoint — the sign-ins that a crashed run still missed, for the retry of the same turn.
 *
 * `resumeOnError` takes the turn up again. The saved conversation shows the model that a call did not run, so the model
 * may just answer. The retry must know that a sign-in is missing, or that answer passes for a finished turn
 * (`missingSignIn.ts`).
 *
 *  - WRITTEN by a crash checkpoint (`runCheckpoint.ts` · `buildCheckpoint`), and only when a sign-in is missing.
 *  - READ by `resumeOnError` only. The next message of the person (`followUp`, `run({ continueFrom })`) starts a new
 *    turn, and a new turn misses nothing yet.
 *  - The fact, never the link or the provider's session id: state has neither, so a saved run cannot leak them.
 *
 * The saved conversation ends with the last pass that was completed, so the list must not say less than that
 * conversation does. It has every sign-in that was missing when that pass ended, also when the pass that crashed got it:
 * the model does not read of that, and it can call the tool again. It also has what the pass that crashed missed.
 * The list is state, but the state of a pass that was cut off cannot always be read (`reactMode: 'dynamic-whole-pass'`).
 * So the run keeps a copy beside it, in its checkpoint tracker ({@link TrackedSignIns}).
 */
import { readOwnList } from '../../lib/boundedJson.js';
import { MAX_ENTERED_TOOL_CALLS } from './honesty/enteredToolCalls.js';
import type { MissingSignIn } from './missingSignIn.js';
import { isRecord } from './recordedCalls/record.js';

/** One per service, and each needed a call. */
const MAX_MISSING_SIGN_INS = MAX_ENTERED_TOOL_CALLS;
const FIELDS = ['id', 'service', 'tool', 'iteration'] as const;

/** What a run misses, as its checkpoint needs it. */
export interface TrackedSignIns {
  /** At this moment. */
  readonly now: readonly MissingSignIn[];
  /** When the last completed pass ended, which is where the saved conversation ends. */
  readonly saved: readonly MissingSignIn[];
}

interface Tracker {
  missingSignIns?: TrackedSignIns;
}

/** The list of the run changed (`missingSignIn.ts`). */
export function trackMissingSignIns(
  tracker: Tracker | undefined,
  missing: readonly MissingSignIn[],
): void {
  if (tracker === undefined) return;
  const now = missing.map(({ id, service, tool, iteration }) => ({ id, service, tool, iteration }));
  tracker.missingSignIns = { now, saved: tracker.missingSignIns?.saved ?? [] };
}

/** A pass was completed, and its conversation is saved. */
export function saveMissingSignIns(tracker: Tracker): void {
  const now = tracker.missingSignIns?.now;
  if (now !== undefined) tracker.missingSignIns = { now, saved: now };
}

/** The list for the checkpoint of a run that crashed, one row for each service. `undefined` when nothing is missing. */
export function missingSignInsOf(tracker: Tracker): readonly MissingSignIn[] | undefined {
  const { now, saved } = tracker.missingSignIns ?? { now: [], saved: [] };
  const rows = new Map([...saved, ...now].map((one) => [one.service, one]));
  return rows.size === 0 ? undefined : [...rows.values()].slice(0, MAX_MISSING_SIGN_INS);
}

/** The list read off a STORED checkpoint, detached. A list that is damaged is refused, never skipped. */
export function admitMissingSignIns(checkpoint: object): readonly MissingSignIn[] | undefined {
  const field = Object.getOwnPropertyDescriptor(checkpoint, 'missingSignIns');
  if (field === undefined ? !('missingSignIns' in checkpoint) : isAbsent(field)) return undefined;
  const list =
    field?.enumerable === true ? readOwnList(field.value, MAX_MISSING_SIGN_INS) : undefined;
  if (list === undefined || list.unread !== 0) return refuse();
  const rows = list.entries.map((entry) => copyOf(entry) ?? refuse());
  return rows.length === 0 ? undefined : rows;
}

const isAbsent = (field: PropertyDescriptor): boolean =>
  'value' in field && field.value === undefined;

function copyOf(value: unknown): MissingSignIn | undefined {
  if (!isRecord(value) || Reflect.ownKeys(value).length !== FIELDS.length) return undefined;
  const [id, service, tool, iteration] = FIELDS.map(
    (name): unknown => Object.getOwnPropertyDescriptor(value, name)?.value,
  );
  return typeof id === 'string' &&
    typeof service === 'string' &&
    typeof tool === 'string' &&
    typeof iteration === 'number' &&
    Number.isSafeInteger(iteration)
    ? { id, service, tool, iteration }
    : undefined;
}

function refuse(): never {
  throw new TypeError(
    '[resumeOnError] checkpoint missingSignIns must be a list of { id, service, tool, iteration } when present.',
  );
}
