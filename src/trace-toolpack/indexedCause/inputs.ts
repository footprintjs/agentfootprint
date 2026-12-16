import { ownData } from '../../lib/boundedJson.js';

/** Private producer diagnosis on the already admitted names-only root. A
 * missing earlier write is compatible with a pre-run value, a default or
 * absence. No inference about which occurred, or what the model used. */
export function inspectInputs(log: readonly unknown[], key: string) {
  if (typeof key !== 'string' || !key || key.length > 512) return;
  // Take exactly the latest commit. Do not fall back to an earlier occurrence
  // if the selected field was written several times in the same commit.
  for (let at = log.length - 1; at >= 0; at--) {
    const { idx, runtimeStageId, trace } = ownData(log[at]);
    if (idx !== at || !Array.isArray(trace) || typeof runtimeStageId !== 'string') return;
    const writes = trace.filter((row) => row.path === key);
    if (!writes.length) continue;
    if (writes.length !== 1) return;
    const { readKeys } = ownData(writes[0]);
    if (
      !Array.isArray(readKeys) ||
      readKeys.length > 128 ||
      !readKeys.every((name) => typeof name === 'string' && name.length <= 512)
    )
      return;
    const missing = new Set<string>(readKeys);
    for (let before = at - 1; before >= 0 && missing.size; before--) {
      const row = ownData(log[before]);
      if (row.idx !== before || !Array.isArray(row.trace)) return;
      for (const write of row.trace) missing.delete(write.path);
    }
    return Object.freeze({
      key,
      commitIdx: at,
      runtimeStageId,
      noEarlierWrite: Object.freeze([...missing]),
    });
  }
  return undefined;
}
