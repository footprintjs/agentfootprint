import { toWireJson } from '../../../lib/wireJson.js';
import { isArtifactRef, isPointerRef } from '../../../artifacts/naming.js';
import { computeArtifactDigest } from '../../../artifacts/payload.js';
import {
  RECORDING_INDEX_ARTIFACT_KIND,
  RECORDING_MEDIA_TYPE,
} from '../../../artifacts/recordingArtifact.js';
import type { ArtifactMeta, ArtifactScope } from '../../../artifacts/types.js';
import { identityNamespace } from '../../../memory/identity/types.js';
import { RECORDING_PARTS_LIMITS } from '../recordingParts/format.js';

/** Host-only description of the exact root ticket. */
export interface RecordedCauseTicket {
  readonly ref: ArtifactMeta['ref'];
  readonly bytes: number;
  readonly digest: string;
  readonly runId: string;
}

export function scopeKey(scope: ArtifactScope): string {
  const { conversationId, principal, tenant } = scope;
  if (
    !conversationId ||
    [conversationId, principal, tenant].some(
      (value) => value !== undefined && (typeof value !== 'string' || value.length > 4096),
    )
  )
    throw Error('Invalid recording scope.');
  return identityNamespace({ conversationId, principal, tenant });
}

/** Validate before any asynchronous work and retain no adapter-owned object. */
export function ticketOf(row: ArtifactMeta): RecordedCauseTicket {
  const { ref, kind, mediaType, bytes, digest, origin, pointer } = row;
  const runId = origin?.runId;
  if (
    kind !== RECORDING_INDEX_ARTIFACT_KIND ||
    mediaType !== RECORDING_MEDIA_TYPE ||
    !isArtifactRef(ref) ||
    isPointerRef(ref) ||
    pointer !== undefined ||
    !Number.isSafeInteger(bytes) ||
    bytes < 1 ||
    bytes > RECORDING_PARTS_LIMITS.indexBytes ||
    typeof runId !== 'string' ||
    !runId.length ||
    runId.length > 1024 ||
    typeof digest !== 'string' ||
    !/^sha-256:[a-f0-9]{64}$/.test(digest)
  )
    throw Error('Invalid recording ticket.');
  return Object.freeze({ ref, bytes, digest, runId });
}

// Authority comes from the host. Bind the index to that recording,
// including the owner of the event timeline and the distinct engine leg.
export function revisionFor(scope: ArtifactScope, ticket: RecordedCauseTicket, engine: string) {
  return computeArtifactDigest(
    toWireJson([
      'agentfootprint.recorded-cause.v1',
      scopeKey(scope),
      ticket.ref,
      ticket.bytes,
      ticket.digest,
      ticket.runId,
      engine,
    ]),
  );
}
