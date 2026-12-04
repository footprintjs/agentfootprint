import { TURN_CATALOG_HEADER } from '../../../lib/saidByPerson.js';
import { throwIfAborted } from '../../../lib/abort.js';
import type { TypedScope } from 'footprintjs';
import type { CatalogAttempt } from '../../../provider-contract/turnCatalog.js';
import { sha256Hex } from '../../../lib/sha256.js';
import { sameIdentity } from '../callerIdentity.js';
import { coverageInForce, privateFieldsInForce } from '../../../redaction/runRedaction.js';
import type { AgentState } from '../types.js';
import { projectSnapshot, LIMITS } from './snapshot.js';
import { ownsCatalogLeg, bindCatalogLeg, coveredCatalog } from './continuation.js';
import { reopen } from './read.js';
import type { CatalogCapture, TurnResourceCatalog } from './types.js';

type Projection = NonNullable<ReturnType<typeof projectSnapshot>>;
type Scope = TypedScope<AgentState>;
export interface CatalogRun {
  port: TurnResourceCatalog;
  capture?: CatalogCapture;
  current?: Projection;
  retry?: { readonly previousLegId: string; readonly capture?: CatalogCapture };
}
function mayRetain(scope: Scope): boolean {
  return (
    coverageInForce(scope).state === 'declared-none' && privateFieldsInForce(scope) === undefined
  );
}
const noSnapshot = () => ({ status: 'unavailable', capturedAt: Date.now() } as const);

export async function startCatalog(scope: Scope, run: CatalogRun, runId: string) {
  const identity = Object.freeze({ ...scope.runIdentity });
  const ctx = Object.freeze({
    runId,
    turn: scope.turnNumber,
    identity,
    startedAt: scope.turnStartMs,
  });
  const signal = scope.$getEnv?.()?.signal;
  let capture: CatalogCapture = noSnapshot();
  if (run.retry) {
    const previous = run.retry.capture;
    const address = previous?.address;
    if (
      address &&
      ownsCatalogLeg(run.port, address, run.retry.previousLegId) &&
      address.turn === ctx.turn &&
      sameIdentity(address.identity, identity)
    ) {
      bindCatalogLeg(run.port, address, run.retry.previousLegId, runId);
      capture = mayRetain(scope) ? previous : coveredCatalog(previous);
    }
  } else {
    try {
      const retainForRecording = mayRetain(scope);
      const source = await run.port.capture(ctx, { ...LIMITS, retainForRecording }, signal);
      if (source?.status === 'withheld') capture = { status: 'withheld', capturedAt: Date.now() };
      const snapshot = source && 'rows' in source && projectSnapshot(ctx, source);
      if (snapshot) {
        run.current = snapshot;
        capture = {
          status: snapshot.status,
          address: snapshot.address,
          capturedAt: Date.now(),
          ...(retainForRecording && { retained: true }),
        };
      }
    } catch {
      throwIfAborted(signal);
    }
  }
  throwIfAborted(signal);
  run.capture = capture;
  scope.turnCatalogCapture = capture;
}

export async function prepareCatalogAttempt(
  scope: Scope,
  run: CatalogRun,
  model: string,
): Promise<CatalogAttempt> {
  const capture = run.capture ?? scope.turnCatalogCapture;
  const address = capture?.address;
  const signal = scope.$getEnv?.()?.signal;
  if (
    address &&
    (!sameIdentity(address.identity, scope.runIdentity) || address.turn !== scope.turnNumber)
  )
    throw new Error('Catalog scope changed');
  if (address && !run.current) {
    if (run.port.canRecover(address, scope.runIdentity) !== true)
      throw new Error('Catalog recovery withheld');
    run.current = await reopen(run.port, address, signal);
    if (!run.current || run.port.canRecover(address, scope.runIdentity) !== true)
      throw new Error('Original catalog unavailable');
  }
  const text =
    run.current?.text ??
    TURN_CATALOG_HEADER +
      JSON.stringify({ status: capture?.status === 'withheld' ? 'withheld' : 'unavailable' });
  const frameSha256 = sha256Hex(text);
  const rows: { operation: string; status: string; index?: number; frameSha256?: string }[] = [];
  const write = () => {
    scope.turnCatalogAttempts = rows.map((row) => ({ ...row }));
  };
  return {
    enter(actualModel, operation) {
      throwIfAborted(signal);
      if (rows.length >= 64) throw new Error('Turn catalog attempt limit exceeded');
      const row: (typeof rows)[number] = { operation, status: 'withheld' };
      rows.push(row);
      write();
      const authorize = () => {
        throwIfAborted(signal);
        if (
          actualModel !== model ||
          (address &&
            (run.port.canServe(address, { model: actualModel, operation }) !== true ||
              !sameIdentity(address.identity, scope.runIdentity) ||
              address.turn !== scope.turnNumber))
        ) {
          write();
          throw new Error('Turn resource catalog disclosure withheld');
        }
      };
      authorize();
      return {
        text,
        authorize,
        record(index) {
          Object.assign(row, {
            status: 'invoked',
            index,
            ...(capture?.retained && mayRetain(scope) && { frameSha256 }),
          });
          write();
        },
        settled() {
          row.status = 'response';
          write();
        },
      };
    },
  };
}
