/** Bounded reads over the existing store. No new store, scope, or ref grammar. */
import { registerScope, type EvidenceGrant } from './scopedEvidence.js';
import { isArtifactRef } from '../artifacts/naming.js';
import {
  canonicalPayloadBytes,
  decodeCanonicalPayload,
  payloadShapeOf,
} from '../artifacts/payload.js';
import {
  ArtifactIntegrityError,
  type ArtifactScope,
  type ArtifactStore,
} from '../artifacts/types.js';
import type {
  AnswerEvidenceRefusal,
  AnswerEvidenceResolution,
  AnswerEvidenceResolver,
} from './types.js';

/** @internal Run-local read session. Closing invalidates even retained readers. */
export function createAnswerEvidenceResolver(
  store: ArtifactStore | undefined,
  scope: ArtifactScope,
  limits: { readonly maxReads: number; readonly maxBytes: number },
  signal: AbortSignal,
): {
  readonly resolver: AnswerEvidenceResolver;
  resolvedRefs(): string[];
  failureReason(): AnswerEvidenceRefusal | undefined;
  close(): ReadonlySet<string>;
} {
  const boundScope = Object.freeze({ ...scope });
  type Subscribers = Set<EvidenceGrant | undefined>;
  const cache = new Map<
    string,
    { pending: Promise<AnswerEvidenceResolution>; subscribers: Subscribers }
  >();
  const grants = new Set<EvidenceGrant>();
  const resolved = new Set<string>();
  const scoped = new Map<string, Set<EvidenceGrant>>();
  let reads = 0;
  let pendingReads = 0;
  let reservedBytes = 0;
  let closed = false;
  let failure: AnswerEvidenceRefusal | undefined;
  const unavailable = (reason: AnswerEvidenceRefusal): AnswerEvidenceResolution => {
    failure ??= reason;
    return { ok: false, reason };
  };
  const isClosed = () => closed || signal.aborted;

  const load = async (
    ref: string,
    kind: string,
    subscribers: Subscribers,
  ): Promise<AnswerEvidenceResolution> => {
    // A shared read belongs to every authorized subscriber. Delivery below
    // still requires the requesting slot's own current authority.
    const wanted = () => subscribers.has(undefined) || [...subscribers].some((g) => g?.active());
    if (!store) return unavailable('no-store');
    try {
      const described = await store.head(boundScope, ref);
      if (isClosed()) return unavailable('closed');
      if (!wanted()) return { ok: false, reason: 'closed' };
      if (described === null) return unavailable('missing-or-expired');
      // Memory stores may return their own metadata object: snapshot before the
      // next await, and never hand that live value to an author callback.
      const head = structuredClone(described);
      if (head.ref !== ref || !Number.isSafeInteger(head.bytes) || head.bytes < 0)
        return unavailable('invalid-record');
      if (head.kind !== kind) return unavailable('kind-mismatch');
      if (head.bytes > limits.maxBytes - reservedBytes) return unavailable('max-bytes');
      reservedBytes += head.bytes; // Reserve before await: parallel reads share this budget.
      const record = await store.get(boundScope, ref);
      if (isClosed()) return unavailable('closed');
      if (!wanted()) return { ok: false, reason: 'closed' };
      if (record === null) return unavailable('missing-or-expired');
      const meta = structuredClone(record.meta);
      if (
        meta.ref !== ref ||
        meta.kind !== kind ||
        meta.bytes !== head.bytes ||
        meta.digest !== head.digest ||
        meta.createdAt !== head.createdAt ||
        meta.expiresAt !== head.expiresAt ||
        meta.mediaType !== head.mediaType
      )
        return unavailable('invalid-record');
      // get is the store's verifying read, including its own expiry clock.
      // A nonconforming adapter may allocate too much inside get; the port has
      // no bounded-read verb. Never deliver an understated parcel as accepted.
      const bytes = canonicalPayloadBytes(record.data);
      if (bytes.byteLength !== meta.bytes) return unavailable('invalid-record');
      if (bytes.byteLength > limits.maxBytes) return unavailable('max-bytes');
      const data = decodeCanonicalPayload(payloadShapeOf(record.data), bytes.slice());
      if (isClosed()) return unavailable('closed');
      if (!wanted()) return { ok: false, reason: 'closed' };
      if (subscribers.has(undefined)) resolved.add(ref);
      return { ok: true, record: { meta, data } };
    } catch (error) {
      if (isClosed()) return unavailable('closed');
      if (!wanted()) return { ok: false, reason: 'closed' };
      return unavailable(
        error instanceof ArtifactIntegrityError ? 'digest-mismatch' : 'store-error',
      );
    }
  };
  const bind = (grant?: EvidenceGrant): AnswerEvidenceResolver =>
    Object.freeze({
      async resolve(
        ref: string,
        options: { readonly kind: string },
      ): Promise<AnswerEvidenceResolution> {
        if (isClosed()) return unavailable('closed');
        if (grant && !grant.active()) return { ok: false, reason: 'closed' };
        if (!isArtifactRef(ref) || options === null || typeof options !== 'object')
          return unavailable('invalid-input');
        const descriptor = Object.getOwnPropertyDescriptor(options, 'kind');
        if (
          !descriptor ||
          !('value' in descriptor) ||
          typeof descriptor.value !== 'string' ||
          descriptor.value.trim() === '' ||
          descriptor.value.length > 256
        )
          return unavailable('invalid-input');
        const kind = descriptor.value;
        const key = JSON.stringify([ref, kind]);
        let entry = cache.get(key);
        if (!entry) {
          if (reads >= limits.maxReads) return unavailable('max-reads');
          reads++;
          pendingReads++;
          const subscribers: Subscribers = new Set([grant]);
          const pending = load(ref, kind, subscribers)
            .then((result) => {
              // All subscribers may have retired while the store was pending.
              // An abandoned load is no evidence about a later grant. A fresh
              // attempt is still charged against both shared budgets.
              if (!result.ok && result.reason === 'closed') cache.delete(key);
              return result;
            })
            .finally(() => {
              pendingReads--;
            });
          entry = { pending, subscribers };
          cache.set(key, entry);
        } else entry.subscribers.add(grant);
        const result = await entry.pending;
        if (isClosed()) return unavailable('closed');
        if (grant && !grant.active()) return { ok: false, reason: 'closed' };
        if (result.ok) {
          if (!grant) resolved.add(ref);
          else {
            const owners = scoped.get(ref) ?? new Set<EvidenceGrant>();
            owners.add(grant);
            scoped.set(ref, owners);
          }
        }
        // One callback cannot mutate a cached parcel subsequently used by another
        // check. Metadata and data are detached on every successful delivery.
        return result.ok ? { ok: true, record: structuredClone(result.record) } : { ...result };
      },
    });
  const resolver = bind();
  registerScope(resolver, (grant) => {
    if (!closed) grants.add(grant);
    return bind(grant);
  });
  return {
    resolver,
    // Before close, only the original validator can cite its own reads.
    // A routed read cannot retroactively authorize a host evidenceRef.
    resolvedRefs: () => [...resolved],
    failureReason: () => failure ?? (pendingReads > 0 ? 'closed' : undefined),
    close() {
      closed = true;
      // Take one synchronous decision per obligation for both the row and
      // the references. No extra permission callback between the two.
      const retired = new Set<string>();
      for (const grant of grants) if (!grant.retain()) retired.add(grant.id);
      if (signal.aborted) for (const grant of grants) retired.add(grant.id);
      for (const [ref, owners] of scoped) {
        if ([...owners].some((g) => !retired.has(g.id))) resolved.add(ref);
      }
      grants.clear();
      scoped.clear();
      cache.clear();
      return retired;
    },
  };
}
