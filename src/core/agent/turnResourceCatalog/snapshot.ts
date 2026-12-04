import { sha256Hex } from '../../../lib/sha256.js';
import { TURN_CATALOG_HEADER } from '../../../lib/saidByPerson.js';
import type {
  TurnCatalogSnapshot,
  TurnResource,
  TurnCatalogAddress,
  TurnCatalogContext,
} from './types.js';

export const LIMITS = Object.freeze({ rows: 32, bytes: 8192 });
const encode = (status: string, rows: readonly TurnResource[]) =>
  TURN_CATALOG_HEADER + JSON.stringify({ status, rows });
const field = (s: unknown, max: number): s is string =>
  typeof s === 'string' && s.length > 0 && s.length <= max;

export function projectSnapshot(context: TurnCatalogContext, source: TurnCatalogSnapshot) {
  const { ref, generation, rows: offered, status: sourceStatus } = source;
  if (
    source.asOf !== context.startedAt ||
    !field(ref, 256) ||
    !field(generation, 256) ||
    !Array.isArray(offered) ||
    !['complete', 'partial'].includes(sourceStatus)
  )
    return;
  let status = offered.length > LIMITS.rows ? ('partial' as const) : sourceStatus;
  const rows: TurnResource[] = [];
  for (let i = 0; i < Math.min(offered.length, LIMITS.rows); i++) {
    const row = offered[i];
    const { kind, ref: rowRef, label } = row ?? {};
    if (!field(kind, 128) || !field(rowRef, 512) || (label !== undefined && !field(label, 512))) {
      status = 'partial';
      break;
    }
    const next = {
      kind,
      ref: rowRef,
      ...(label !== undefined && { label }),
    };
    rows.push(next);
    if (new TextEncoder().encode(encode('complete', rows)).length > LIMITS.bytes) {
      rows.pop();
      status = 'partial';
      break;
    }
  }
  const text = encode(status, rows);
  const address: TurnCatalogAddress = Object.freeze({
    ...context,
    ref,
    generation,
    frameSha256: sha256Hex(text),
  });
  return { text, rows, address, status };
}
