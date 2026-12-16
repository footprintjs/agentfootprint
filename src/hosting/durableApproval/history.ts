import type { HostedInvocation, HostedTurn } from '../../core/runnerLive.js';
import type { ApprovalBinding, ApprovalClaim, SessionRow } from './types.js';
import { sha256Hex } from '../../lib/sha256.js';
import {
  RECORDING_ARTIFACT_KIND,
  RECORDING_MEDIA_TYPE,
} from '../../artifacts/recordingArtifact.js';
import { lazyRequire } from '../../lib/lazyRequire.js';

export interface ApprovalAddress {
  readonly sessionId: string;
  readonly userId: string;
  readonly conversationId: string;
  readonly tenant?: string;
  readonly recordingRef: string;
  readonly runId: string;
  readonly stage: string;
}

export interface ApprovalHistoryPolicy {
  readonly store: Pick<import('../../artifacts/types.js').ArtifactStore, 'get'>;
  /** The recording still exists and this principal may read this exact leg and stage. */
  recording: (address: ApprovalAddress) => boolean;
  /** Access to ordinary service results alone does not grant historical access. */
  historicalService: (address: ApprovalAddress) => boolean;
}

export interface ApprovalProjection {
  readonly runId: string;
  readonly stage: string;
  readonly status: 'accepted';
}

export interface ApprovalHistoryWitness {
  address: ApprovalAddress;
  generation: number;
  bytes: number;
  gateHash: string;
  recordingDigest: string;
  binding: string;
  receiptId: string;
}

interface Leg {
  readonly runId: string;
  readonly stage: string;
  readonly claim: ApprovalClaim;
  open: boolean;
  receiptId?: string;
}

export interface PendingProof {
  readonly claim: ApprovalClaim;
  active: boolean;
  completedLeg?: Leg;
  witness?: ApprovalHistoryWitness;
}

function sameAddress(a: ApprovalAddress, b: ApprovalAddress) {
  return (
    a.sessionId === b.sessionId &&
    a.userId === b.userId &&
    a.tenant === b.tenant &&
    a.conversationId === b.conversationId &&
    a.recordingRef === b.recordingRef &&
    a.runId === b.runId &&
    a.stage === b.stage
  );
}

/** Check a misplaced or modified witness against the accepted service row.
 * The private SQLite database and the host's grants are trusted. */
function bindingOf(w: Omit<ApprovalHistoryWitness, 'binding'>, effectKey: string) {
  return sha256Hex(
    JSON.stringify([
      w.gateHash,
      w.generation,
      w.address,
      w.bytes,
      w.recordingDigest,
      w.receiptId,
      effectKey,
    ]),
  );
}

/** Only the SQLite host and a native resumed child share this port. No service lookup dispatches. */
export function historyPort(
  policy: ApprovalHistoryPolicy,
  current: () => PendingProof | undefined,
  rowFor: (id: string) => SessionRow | undefined,
  revision: string,
  serve: (a: ApprovalAddress) => Promise<boolean>,
  confirm: (key: string, id: string) => Promise<boolean>,
) {
  const { AsyncLocalStorage } = lazyRequire<typeof import('node:async_hooks')>('node:async_hooks');
  const legs = new AsyncLocalStorage<Leg>();
  async function present(a: ApprovalAddress, bytes: number, digest: string) {
    const entry = await policy.store.get(
      {
        principal: a.userId,
        conversationId: a.conversationId,
        ...(a.tenant !== undefined && { tenant: a.tenant }),
      },
      a.recordingRef,
    );
    if (!entry || typeof entry.data !== 'string') return false;
    const { meta, data } = entry;
    return (
      meta.origin?.runId === a.runId &&
      meta.ref === a.recordingRef &&
      meta.bytes === bytes &&
      meta.kind === RECORDING_ARTIFACT_KIND &&
      meta.mediaType === RECORDING_MEDIA_TYPE &&
      meta.pointer === undefined &&
      (meta.expiresAt === undefined || meta.expiresAt > Date.now()) &&
      (meta.digest === undefined || meta.digest === 'sha-256:' + digest) &&
      sha256Hex(data) === digest
    );
  }
  const allowed = (a: ApprovalAddress) =>
    policy.recording(a) === true && policy.historicalService(a) === true;
  // Reading bytes can yield long enough for either authorization to change.
  // Recheck before the receipt lookup and again before serving its projection.
  async function available(a: ApprovalAddress, bytes: number, digest: string) {
    if (!allowed(a) || !(await serve(a)) || !allowed(a)) return false;
    if (!(await present(a, bytes, digest)) || !allowed(a)) return false;
    return serve(a);
  }
  function bind(invocation: HostedInvocation) {
    const pending = current();
    if (!pending?.claim.approved) return;
    const { claim } = pending;
    const gate = JSON.parse(claim.gate) as ApprovalBinding;
    invocation.withinChild?.(async (link, invoke) => {
      const runId = invocation.runId();
      if (
        !runId ||
        current() !== pending ||
        !pending.active ||
        !link.stage ||
        gate.occurrence !== link.occurrence ||
        gate.childGate !== link.childGate ||
        gate.requestId !== link.requestId ||
        gate.revision !== link.revision
      )
        return invoke();
      const leg: Leg = { claim, stage: link.stage, open: true, runId };
      try {
        const result = await legs.run(leg, invoke);
        if (leg.receiptId && pending.active) pending.completedLeg = leg;
        return result;
      } finally {
        leg.open = false;
      }
    });
  }
  function accepted(pending: PendingProof, receiptId: string) {
    const leg = legs.getStore();
    if (leg?.open && leg.claim === pending.claim) leg.receiptId = receiptId;
  }
  async function finalize(turn: HostedTurn) {
    const pending = current(),
      leg = pending?.completedLeg,
      recording = turn.recording;
    if (
      !pending?.active ||
      !leg?.receiptId ||
      leg.open ||
      !recording?.approvalDigest ||
      turn.conversation?.runId !== leg.runId
    )
      return;
    const { claim } = pending;
    const { scope, receipt } = recording;
    const identity = turn.conversation.identity;
    if (
      !identity ||
      scope.principal !== claim.userId ||
      identity.principal !== scope.principal ||
      identity.tenant !== scope.tenant ||
      identity.conversationId !== scope.conversationId
    )
      return;
    const address = Object.freeze({
      userId: claim.userId,
      sessionId: claim.sessionId,
      runId: leg.runId,
      stage: leg.stage,
      conversationId: scope.conversationId,
      ...(scope.tenant !== undefined && { tenant: scope.tenant }),
      recordingRef: receipt.ref,
    });
    try {
      if (
        !(await available(address, receipt.bytes, recording.approvalDigest)) ||
        !allowed(address) ||
        !pending.active ||
        claim.signal?.aborted
      )
        return;
      const gateHash = sha256Hex(claim.gate);
      const proof = {
        address,
        bytes: receipt.bytes,
        recordingDigest: recording.approvalDigest,
        generation: claim.generation,
        gateHash,
        receiptId: leg.receiptId,
      };
      pending.witness = { ...proof, binding: bindingOf(proof, claim.effectKey) };
    } catch {
      /* Missing authority withholds the optional witness. */
    }
  }
  async function read(input: ApprovalAddress): Promise<ApprovalProjection | undefined> {
    try {
      const a = Object.freeze({ ...input });
      const row = rowFor(a.sessionId);
      if (
        !row?.history ||
        row.phase !== 'done' ||
        row.protected !== 1 ||
        row.owner !== a.userId ||
        row.effectRevision !== revision ||
        !row.receiptId ||
        !row.effectKey
      )
        return;
      const proof = JSON.parse(row.history) as ApprovalHistoryWitness;
      if (
        proof.binding !== bindingOf(proof, row.effectKey) ||
        !sameAddress(proof.address, a) ||
        proof.receiptId !== row.receiptId ||
        proof.generation !== row.generation ||
        !/^[a-f0-9]{64}$/.test(proof.gateHash)
      )
        return;
      if (!(await available(a, proof.bytes, proof.recordingDigest)) || !allowed(a)) return;
      if (!(await confirm(row.effectKey, row.receiptId))) return;
      if (!(await available(a, proof.bytes, proof.recordingDigest)) || !allowed(a)) return;
      const latest = rowFor(a.sessionId);
      if (
        latest?.history !== row.history ||
        latest.phase !== 'done' ||
        latest.generation !== row.generation ||
        latest.effectKey !== row.effectKey ||
        latest.receiptId !== row.receiptId ||
        latest.owner !== a.userId ||
        latest.effectRevision !== revision ||
        latest.protected !== 1
      )
        return;
      return Object.freeze({ runId: a.runId, stage: a.stage, status: 'accepted' as const });
    } catch {
      return;
    }
  }
  return { accepted, bind, finalize, read };
}
