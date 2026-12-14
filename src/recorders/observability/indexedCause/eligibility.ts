import { readOwnList } from '../../../lib/boundedJson.js';
import { REDACTION_MARKER_ID } from '../../../redaction/marker.js';

// These channels need their own readers. Even an unreadable inventory or
// witness cannot be treated as though the caller never supplied one.
const channels = [
  'readSources',
  'capture',
  'captureExtent',
  'captureWitness',
  'sourceLinks',
  'subflows',
];

/** Shared by the optional live fallback and the saved commit index.
 * A live policy can be stripped by serialization. Its marker still binds. */
export function mayReadPrefixes(snapshot: unknown): boolean {
  try {
    if (!snapshot || typeof snapshot !== 'object') return false;
    for (const name of channels) if (Object.hasOwn(snapshot, name)) return false;
    const descriptor = Object.getOwnPropertyDescriptor(snapshot, 'recorders');
    if (!descriptor) return true;
    if (!('value' in descriptor)) return false;
    const rows = readOwnList(descriptor.value, 1024);
    if (!rows || rows.unread) return false;
    for (const row of rows.entries) {
      if (!row || typeof row !== 'object') return false;
      const id = Object.getOwnPropertyDescriptor(row, 'id')?.value;
      if (typeof id !== 'string' || !id.length || id === REDACTION_MARKER_ID) return false;
    }
    return true;
  } catch {
    return false;
  }
}
