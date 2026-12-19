import { ownData } from '../../../lib/boundedJson.js';
import { isPlaceholder } from '../../../redaction/marker.js';
import { fieldSource } from '../fields/source.js';
import type { Obligation, VerificationSetup } from '../types.js';
import type { ObservationField, ObservationVerificationOptions } from './types.js';

/** Use the same native uniqueness checks and per-validation snapshot as the
 * ordinary tool reader. Older readings need an explicit tool-free parent. */
export function observationSource(
  { revision, allowed, read }: ObservationVerificationOptions,
  fields: ReadonlyMap<string, ObservationField>,
) {
  const readers = new Map<string, VerificationSetup['read']>();
  function reader(tool: string, history?: string) {
    const key = JSON.stringify([tool, history]);
    let use = readers.get(key);
    if (!use) {
      use = fieldSource({
        revision,
        source:
          history === undefined
            ? { mode: 'tool', name: tool }
            : { mode: 'parent', occurrence: history },
        allowed: (occurrence) => !isPlaceholder(occurrence) && allowed(tool, occurrence),
        async read(occurrence, signal) {
          const receipt = await read(tool, occurrence, signal);
          if (!receipt) return;
          const row = ownData(receipt, ['tool', 'occurrence', 'revision', 'values']);
          if (row.tool !== tool) return;
          return {
            occurrence: row.occurrence as string,
            revision: row.revision as string,
            values: row.values as Readonly<Record<string, unknown>>,
          };
        },
      }).witness;
      readers.set(key, use);
    }
    return use;
  }
  const witness: VerificationSetup['read'] = async (obligation, context) => {
    const field = fields.get(obligation.id);
    if (!field) return;
    const slot = { ...obligation, id: field.key };
    const [primary, other] = await Promise.all([
      reader(field.tool, field.historicalOccurrence)(slot, context),
      field.compare && reader(field.compare.tool)(slot, context),
    ]);
    if (!primary || (field.compare && !other)) return;
    // One compound witness, no delimiter collisions. Overlong pairs are
    // refused by the same 256-character occurrence bound as a single call.
    const occurrence = other
      ? JSON.stringify([primary.occurrence, other.occurrence])
      : primary.occurrence;
    return {
      occurrence,
      revision,
      data: { primary: primary.data, ...(other && { other: other.data }) },
    };
  };
  function authorized({ id }: Obligation, occurrence?: string) {
    const field = fields.get(id);
    if (!field) return false;
    if (!field.compare) return allowed(field.tool, occurrence);
    const [first, second] = occurrence === undefined ? [] : (JSON.parse(occurrence) as string[]);
    return allowed(field.tool, first) === true && allowed(field.compare.tool, second) === true;
  }
  return { read: witness, allowed: authorized };
}
