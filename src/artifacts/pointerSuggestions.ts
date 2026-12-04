import { isPointerRef } from './naming.js';
import {
  checkPointer,
  PointerObservationDenied,
  snapshotPointerMeta,
  type PointerCheck,
  type PointerLiveness,
} from './pointers.js';
import type { ArtifactMeta, ArtifactStore, ArtifactScope } from './types.js';

export type WantsReader = Pick<ArtifactStore, 'get'> & Partial<Pick<ArtifactStore, 'list'>>;

export interface WantsObservation {
  readonly argName: string;
  readonly ref: string;
  readonly purpose: 'redeem' | 'suggest';
  readonly result: PointerCheck;
}
export interface PointerScan {
  readonly kind: string;
  readonly scanned: number;
  readonly partial: boolean;
}
export interface WantsObservationOptions {
  readonly recordScan?: (scan: PointerScan) => void;
  readonly probe?: PointerLiveness;
  readonly record?: (fact: WantsObservation) => void;
  readonly beforeObserve?: (prepared: Readonly<Record<string, unknown>>) => Promise<boolean>;
  /** Optional admission for the observer. Direct calls use their disclosure permission. */
  readonly canObserve?: () => boolean | Promise<boolean>;
  readonly canDisclose?: () => boolean | Promise<boolean>;
}

export async function observeCandidate(
  store: Pick<ArtifactStore, 'get'>,
  scope: ArtifactScope,
  ref: string,
  meta: ArtifactMeta,
  argName: string,
  purpose: WantsObservation['purpose'],
  options?: WantsObservationOptions,
) {
  const result = await checkPointer(
    store,
    scope,
    ref,
    meta,
    options?.probe,
    options?.canObserve ?? options?.canDisclose,
  );
  options?.record?.({ argName, ref, purpose, result });
  return result.state;
}

/** Inspect only matching candidates in this scope. A limit or failed read is a gap. */
export async function pointerAwareSuggestions(
  store: WantsReader,
  scope: ArtifactScope,
  kind: string,
  arg: string,
  options: WantsObservationOptions | undefined,
  format: (kind: string, live: readonly ArtifactMeta[]) => string,
  refused: ReadonlyMap<string, 'stale' | 'unknown'>,
  sessionCandidates: ArtifactMeta[],
) {
  const live: ArtifactMeta[] = [];
  let cursor: string | undefined;
  let scanned = 0,
    probes = 0,
    unknown = 0,
    pages = 0;
  let sawPointer = false,
    partial = false;
  try {
    do {
      if (options?.canDisclose && !(await options.canDisclose()))
        throw new PointerObservationDenied();
      if (store.list === undefined) return '';
      const page = await store.list(scope, { ...(cursor !== undefined && { cursor }) });
      for (let index = 0; index < page.artifacts.length; index++) {
        if (scanned === 200 || live.length === 10) {
          partial = true;
          break;
        }
        const meta = snapshotPointerMeta(page.artifacts[index]);
        scanned++;
        if (meta.kind !== kind) continue;
        if (isPointerRef(meta.ref) || meta.pointer !== undefined) {
          sawPointer = true;
          const prior = refused.get(meta.ref);
          if (prior) {
            if (prior === 'unknown') unknown++;
            continue;
          }
          if (probes >= 10) {
            partial = true;
            break;
          }
          probes++;
          const result = await observeCandidate(
            store,
            scope,
            meta.ref,
            meta,
            arg,
            'suggest',
            options,
          );
          if (result === 'unknown') unknown++;
          if (result !== 'live') continue;
          if (meta.pointer?.sessionGeneration !== undefined) sessionCandidates.push(meta);
        }
        live.push(meta);
      }
      pages++;
      if (
        page.cursor !== undefined &&
        (live.length === 10 || scanned >= 200 || pages >= 50 || page.cursor === cursor)
      )
        partial = true;
      cursor = page.cursor;
    } while (!partial && live.length < 10 && cursor !== undefined);
  } catch (err) {
    if (err instanceof PointerObservationDenied) throw err;
    if (!options?.probe && !sawPointer) throw err;
    partial = true;
  }
  if (!options?.probe && !sawPointer) return format(kind, live);
  options?.recordScan?.({ kind, scanned, partial });
  let text = live.length
    ? format(kind, live)
    : `The scan found no verified '${kind}' reference among the candidates it checked.`;
  if (unknown) text += ' Other pointers may be stale.';
  if (partial) text += ' The candidate scan was partial.';
  return text;
}
