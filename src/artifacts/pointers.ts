import { identityNamespace } from '../memory/identity/index.js';
import { digestArtifactBuffer } from './payload.js';
import { isPointerRef } from './naming.js';
import {
  InvalidArtifactError,
  type ArtifactMeta,
  type ArtifactScope,
  type ArtifactStore,
} from './types.js';

/** Host-issued opaque identity for one external resource generation. */
export interface ArtifactPointer {
  readonly version: 1;
  readonly resourceId: string;
  /** An opaque SHA-256 digest of the external generation, distinct from the stored payload digest. */
  readonly fingerprint?: string;
  /** Minted by the session owner. A reopened process cannot infer that owner from a session label. */
  readonly sessionGeneration?: string;
}

export type PointerObservation =
  | { readonly state: 'live'; readonly resourceId: string; readonly fingerprint?: string }
  | { readonly state: 'stale' | 'unknown' };

/** Observe the exact resource generation in the requesting artifact scope. */
export type PointerLiveness = (request: {
  readonly scope: ArtifactScope;
  readonly ref: string;
  readonly pointer: ArtifactPointer;
  readonly signal: AbortSignal;
}) => PointerObservation | Promise<PointerObservation>;

const fingerprintPattern = /^sha-256:[a-f0-9]{64}$/;
export function validPointer(value: ArtifactPointer | undefined): value is ArtifactPointer {
  return (
    value != null &&
    value.version === 1 &&
    typeof value.resourceId === 'string' &&
    value.resourceId.length > 0 &&
    value.resourceId.length <= 256 &&
    (value.fingerprint === undefined ||
      (typeof value.fingerprint === 'string' && fingerprintPattern.test(value.fingerprint))) &&
    (value.sessionGeneration === undefined ||
      (typeof value.sessionGeneration === 'string' &&
        /^[a-f0-9-]{36}$/.test(value.sessionGeneration)))
  );
}

export function copyPointer(value: ArtifactPointer): ArtifactPointer {
  if (!validPointer(value))
    throw new InvalidArtifactError('Invalid pointer descriptor or external fingerprint.');
  return Object.freeze({
    version: 1,
    resourceId: value.resourceId,
    ...(value.fingerprint !== undefined && { fingerprint: value.fingerprint }),
    ...(value.sessionGeneration !== undefined && { sessionGeneration: value.sessionGeneration }),
  });
}

// Bind optional fields as well as required ones. A store that loses only the
// generation or expected digest must not silently relax this ticket on reopen.
export function descriptorBinding(ref: string, pointer: ArtifactPointer): Promise<string> {
  const bytes = new TextEncoder().encode(
    JSON.stringify([
      ref,
      pointer.version,
      pointer.resourceId,
      pointer.fingerprint ?? null,
      pointer.sessionGeneration ?? null,
    ]),
  );
  return digestArtifactBuffer(bytes.buffer);
}

/** All claims needed to identify this exact completed write. */
export async function matchesPointerMint(
  ref: string,
  meta: ArtifactMeta,
  descriptor: ArtifactPointer,
  generation?: string,
): Promise<boolean> {
  const marker = meta.pointer;
  return (
    isPointerRef(ref) &&
    meta.ref === ref &&
    validPointer(marker) &&
    marker.resourceId === descriptor.resourceId &&
    marker.fingerprint === descriptor.fingerprint &&
    marker.sessionGeneration === generation &&
    marker.binding === (await descriptorBinding(ref, marker))
  );
}

interface SessionOwner {
  readonly scope: string;
  ref?: string;
}
const sessions = new WeakMap<Pick<ArtifactStore, 'get'>, Map<string, SessionOwner>>();

/** The registrar may supply the current-incarnation predicate for publication. */
export type RegisterPointerCleanup = (
  key: string,
  cleanup: () => Promise<void>,
) => void | (() => boolean);

export function snapshotPointerMeta(meta: ArtifactMeta): ArtifactMeta {
  if (!isPointerRef(meta.ref) && meta.pointer === undefined) return meta;
  return Object.freeze({
    ...meta,
    ...(meta.pointer && { pointer: Object.freeze({ ...meta.pointer }) }),
  });
}

export function bindPointerSession(
  store: ArtifactStore,
  scope: ArtifactScope,
  register?: RegisterPointerCleanup,
) {
  if (!register)
    throw new InvalidArtifactError('This tool context cannot bind a pointer to a tool session.');
  const generation = globalThis.crypto.randomUUID();
  const owner: SessionOwner = { scope: identityNamespace(scope) };
  const owners = sessions.get(store) ?? new Map<string, SessionOwner>();
  let deletion: Promise<void> | undefined;
  const close = async () => {
    owners.delete(generation);
    if (owner.ref !== undefined) await (deletion ??= store.delete(scope, owner.ref));
  };
  sessions.set(store, owners);
  owners.set(generation, owner);
  let registrationCurrent: void | (() => boolean);
  try {
    registrationCurrent = register(generation, close);
  } catch (err) {
    owners.delete(generation);
    throw err;
  }
  return {
    generation,
    discard: close,
    forget: () => {
      owners.delete(generation);
    },
    attach(ref: string) {
      owner.ref = ref;
    },
    assertCurrent() {
      if (owners.get(generation) !== owner || (registrationCurrent && !registrationCurrent()))
        throw new InvalidArtifactError('The tool session closed while minting the pointer.');
    },
  };
}

export function pointerOwnerCurrent(
  store: Pick<ArtifactStore, 'get'>,
  scope: ArtifactScope,
  meta: ArtifactMeta,
): boolean {
  if (meta.pointer?.sessionGeneration === undefined) return true;
  const owner = sessions.get(store)?.get(meta.pointer.sessionGeneration);
  return owner?.scope === identityNamespace(scope) && owner.ref === meta.ref;
}

export interface PointerCheck {
  readonly state: 'live' | 'stale' | 'unknown';
  readonly expected?: string;
  readonly observed?: string;
}
/** A permission refusal ends resolution, including any remaining suggestions. */
export class PointerObservationDenied extends Error {}

export async function checkPointer(
  store: Pick<ArtifactStore, 'get'>,
  scope: ArtifactScope,
  ref: string,
  meta: ArtifactMeta,
  probe?: PointerLiveness,
  canObserve?: () => boolean | Promise<boolean>,
): Promise<PointerCheck> {
  if (!isPointerRef(ref) || meta.ref !== ref || !validPointer(meta.pointer) || probe === undefined)
    return { state: 'unknown' };
  const pointer = copyPointer(meta.pointer);
  const expected = pointer.fingerprint;
  if (
    meta.pointer.binding !== (await descriptorBinding(ref, pointer)) ||
    !pointerOwnerCurrent(store, scope, meta)
  )
    return { state: 'unknown', expected };
  // Admission belongs to dispatch. An observer error, by contrast, gives unknown liveness.
  if (canObserve) {
    if (!(await canObserve())) throw new PointerObservationDenied();
    if (!pointerOwnerCurrent(store, scope, meta)) return { state: 'unknown', expected };
  }
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      Promise.resolve(
        probe({ scope: Object.freeze({ ...scope }), ref, pointer, signal: controller.signal }),
      ),
      new Promise<PointerObservation>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve({ state: 'unknown' });
        }, 1000);
      }),
    ]);
    if (!pointerOwnerCurrent(store, scope, meta)) return { state: 'unknown', expected };
    if (response?.state === 'stale') return { state: 'stale', expected };
    if (response?.state !== 'live' || typeof response.resourceId !== 'string')
      return { state: 'unknown', expected };
    const observed =
      typeof response.fingerprint === 'string' && fingerprintPattern.test(response.fingerprint)
        ? response.fingerprint
        : undefined;
    if (response.resourceId !== pointer.resourceId) return { state: 'stale', expected, observed };
    if ((expected !== undefined || response.fingerprint !== undefined) && observed === undefined)
      return { state: 'unknown', expected };
    return {
      state: expected !== undefined && observed !== expected ? 'stale' : 'live',
      expected,
      observed,
    };
  } catch {
    return { state: 'unknown', expected };
  } finally {
    clearTimeout(timer);
  }
}
