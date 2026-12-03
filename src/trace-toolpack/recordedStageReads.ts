import { readKeysOf } from 'footprintjs';
import { readOwnList } from '../lib/boundedJson.js';
import { captureOwn } from './causeCapture.js';

const MAX_DECLARED_KEYS = 4096;
const MAX_DECLARED_CHARACTERS = 128 * 1024;

/** Names only, from the already served stage. Legacy records keep the names they retained. */
export function recordedStageReadKeys(stage: object): string[] | undefined {
  const captured = captureOwn(stage, 'stageReads');
  const stageReads =
    captured !== null && typeof captured === 'object' && !Array.isArray(captured)
      ? (captured as Record<string, unknown>)
      : undefined;

  const legacy = () => (stageReads === undefined ? undefined : Object.keys(stageReads));

  // JSON drops undefined map values. Admit the engine's retained names as data,
  // without reading a key's value or widening a restricted projection.
  const descriptor = Object.getOwnPropertyDescriptor(stage, 'undefinedReadKeys');
  const list = readOwnList(descriptor?.value, MAX_DECLARED_KEYS);
  if (list === undefined || list.unread > 0 || list.entries.length === 0) return legacy();

  const undefinedReadKeys: string[] = [];
  let remaining = MAX_DECLARED_CHARACTERS;
  for (const key of list.entries) {
    if (typeof key !== 'string' || key.length > remaining) return legacy();
    remaining -= key.length;
    undefinedReadKeys.push(key);
  }
  return readKeysOf({ stageReads, undefinedReadKeys });
}
