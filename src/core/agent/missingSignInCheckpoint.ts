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
 * It is the run's own list at the moment it stopped, so a sign-in that a COMPLETED pass missed, and that no call got
 * since, is always in it. The pass that crashed is not in the saved conversation. What that pass missed or got is in
 * the list too, except under `reactMode: 'dynamic-whole-pass'`, where a pass hands its state on only when it ends.
 */
import { readOwnList } from '../../lib/boundedJson.js';
import { MAX_ENTERED_TOOL_CALLS } from './honesty/enteredToolCalls.js';
import type { MissingSignIn } from './missingSignIn.js';
import { isRecord } from './recordedCalls/record.js';
import type { AgentState } from './types.js';

/** One per service, and each needed a call. */
const MAX_MISSING_SIGN_INS = MAX_ENTERED_TOOL_CALLS;
const FIELDS = ['id', 'service', 'tool', 'iteration'] as const;

/** What the state of a failing run still misses, detached. `undefined` when nothing is missing. */
export function missingSignInsFrom(state: unknown): readonly MissingSignIn[] | undefined {
  const noted = isRecord(state) ? (state as Partial<AgentState>).missingSignIns : undefined;
  if (noted === undefined || noted.length === 0) return undefined;
  return noted
    .slice(0, MAX_MISSING_SIGN_INS)
    .map(({ id, service, tool, iteration }) => ({ id, service, tool, iteration }));
}

/** The same list read off a STORED checkpoint, detached. A list that is damaged is refused, never skipped. */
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
