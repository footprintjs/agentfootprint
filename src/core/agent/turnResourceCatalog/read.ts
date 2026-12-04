import { sameIdentity } from '../callerIdentity.js';
import { projectSnapshot } from './snapshot.js';
import type {
  TurnCatalogAddress,
  TurnCatalogContext,
  CatalogCapture,
  TurnResourceCatalog,
} from './types.js';

function sameAddress(a: TurnCatalogAddress, b: TurnCatalogAddress) {
  return (
    a.frameSha256 === b.frameSha256 &&
    a.ref === b.ref &&
    a.generation === b.generation &&
    a.runId === b.runId &&
    a.turn === b.turn &&
    a.startedAt === b.startedAt &&
    sameIdentity(a.identity, b.identity)
  );
}

export async function reopen(
  port: TurnResourceCatalog,
  address: TurnCatalogAddress,
  signal?: AbortSignal,
) {
  const snapshot = await port.reopen(address, signal);
  if (!snapshot?.origin) return;
  const restored = projectSnapshot(snapshot.origin, snapshot);
  return restored && sameAddress(restored.address, address) ? restored : undefined;
}

/** Record readers obey both the retained recording policy and the host's current scoped grant. */
export async function readTurnResourceCatalog(
  capture: CatalogCapture,
  port: TurnResourceCatalog,
  reader: TurnCatalogContext['identity'],
) {
  const withheld = { status: 'withheld' } as const;
  try {
    const address = capture.address;
    if (!address || !capture.retained || port.canRead(address, reader) !== true) return withheld;
    const snapshot = await reopen(port, address);
    if (!snapshot || port.canRead(address, reader) !== true) return withheld;
    return { status: snapshot.status, rows: snapshot.rows };
  } catch {
    return withheld;
  }
}
