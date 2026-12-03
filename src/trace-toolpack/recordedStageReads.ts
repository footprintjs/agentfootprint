import { readKeysOf } from 'footprintjs';
import { readOwnList } from '../lib/boundedJson.js';
import { captureOwn } from './causeCapture.js';

const MAX_DECLARED_KEYS = 4096;
const MAX_DECLARED_CHARACTERS = 128 * 1024;

export const READ_KEYS_INCOMPLETE =
  'Recorded read names are incomplete. Additional reads may be missing.';

export interface RecordedStageReads {
  readonly keys: string[];
  readonly incomplete: boolean;
}

/** Names only, from the already served stage. Legacy records keep the names they retained. */
export function recordedStageReads(stage: object): RecordedStageReads | undefined {
  const captured = captureOwn(stage, 'stageReads');
  const stageReads =
    captured !== null && typeof captured === 'object' && !Array.isArray(captured)
      ? (captured as Record<string, unknown>)
      : undefined;

  const mapOnly = (incomplete: boolean): RecordedStageReads | undefined =>
    stageReads === undefined && !incomplete
      ? undefined
      : { keys: Object.keys(stageReads ?? {}), incomplete };

  // JSON drops undefined map values. Read the engine's side list as data,
  // leaving the independent keys in the read map intact.
  const field = Object.getOwnPropertyDescriptor(stage, 'undefinedReadKeys');
  if (field === undefined) return mapOnly(false);
  if (!('value' in field)) return mapOnly(true);
  if (field.value === undefined) return mapOnly(false);
  const list = readOwnList(field.value, MAX_DECLARED_KEYS);
  if (list === undefined) return mapOnly(true);
  if (list.entries.length === 0) return mapOnly(false);

  const undefinedReadKeys: string[] = [];
  let remaining = MAX_DECLARED_CHARACTERS;
  let incomplete = list.unread > 0;
  for (const key of list.entries) {
    if (typeof key !== 'string') return mapOnly(true);
    if (key.length > remaining) {
      incomplete = true;
      break;
    }
    remaining -= key.length;
    undefinedReadKeys.push(key);
  }
  return { keys: readKeysOf({ stageReads, undefinedReadKeys }), incomplete };
}
