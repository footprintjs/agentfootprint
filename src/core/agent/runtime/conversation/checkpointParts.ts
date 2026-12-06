import type { AgentState } from '../../types.js';
import type { FoldedSpan } from '../../window/types.js';
import type { FindingsLedger } from '../../findings/types.js';
import type { AgentRunCheckpoint, EvidenceRecoveryCheckpoint } from '../../../runCheckpoint.js';
import type { AnswerReviewCheckpoint } from '../../../runCheckpointTypes.js';
import { MAX_EVIDENCE_RECOVERY_CHARS } from '../../evidence/recovery.js';
import { sourceEvidenceIndex } from '../../../../artifacts/sourceEvidence/guards.js';
import type { SourceEvidenceIndex } from '../../../../artifacts/sourceEvidence/types.js';

/** One own-data reader for finite request state, at both checkpoint doors. */
export function sourceDeclarationCorrectionOf(
  value?: object,
  field:
    | 'sourceDeclarationCorrection'
    | 'sourceDeclarationCorrectionSpent' = 'sourceDeclarationCorrection',
): AgentRunCheckpoint['sourceDeclarationCorrection'] {
  if (value === undefined) return undefined;
  const invalid = (): never => {
    throw new TypeError('Invalid native source declaration correction checkpoint carrier.');
  };
  if (value === null || typeof value !== 'object') return invalid();
  const slot = Object.getOwnPropertyDescriptor(value, field);
  if (slot === undefined) {
    if (field in value) return invalid();
    return undefined;
  }
  if (!slot.enumerable || !('value' in slot)) return invalid();
  const raw: unknown = slot.value;
  if (raw === undefined) return undefined;
  if (field === 'sourceDeclarationCorrectionSpent') {
    if (raw !== true) return invalid();
  } else {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return invalid();
    const prototype = Object.getPrototypeOf(raw);
    if (prototype !== null && prototype !== Object.prototype) return invalid();
    const keys = Reflect.ownKeys(raw),
      spent = Object.getOwnPropertyDescriptor(raw, 'spent');
    if (
      keys.length !== 1 ||
      keys[0] !== 'spent' ||
      spent?.enumerable !== true ||
      !('value' in spent) ||
      spent.value !== true
    )
      return invalid();
  }
  return { spent: true };
}

/** One bounded detached reader for both checkpoint writers and restoration doors. */
export function sourceEvidenceOf(state?: {
  readonly sourceEvidence?: SourceEvidenceIndex;
}): SourceEvidenceIndex | undefined {
  if (state === undefined) return undefined;
  const slot = Object.getOwnPropertyDescriptor(state, 'sourceEvidence');
  if (slot === undefined) return undefined;
  if (!slot.enumerable || !('value' in slot))
    throw new TypeError('Invalid native source evidence checkpoint carrier.');
  if (slot.value === undefined) return undefined;
  try {
    return sourceEvidenceIndex(slot.value);
  } catch {
    throw new TypeError('Invalid native source evidence checkpoint carrier.');
  }
}

/** Both checkpoint doors keep the repair budget separately from conversation text. */
export function evidenceRecoveryOf(
  state?: Partial<AgentState>,
): EvidenceRecoveryCheckpoint | undefined {
  if (state?.evidenceRevisionSpent !== true) return undefined;
  const pending = state.evidenceRecovery;
  return {
    revisionSpent: true,
    // The shared slot may hold the review's carrier: that one rides the
    // review's own field (`answerReviewCheckpointOf`), never this one.
    ...(pending !== undefined &&
      pending.kind !== 'answer-review' &&
      state.evidenceRecoveryUsed !== true && {
        pending: {
          instruction: pending.instruction,
          ...(pending.conclusion !== undefined && { conclusion: pending.conclusion }),
        },
      }),
  };
}

/**
 * The folded spans this run has committed, cloned on the way out.
 *
 * One reader for both carriers — `checkpoint()` and the crash checkpoint
 * `RunCheckpointError` carries — so a conversation cannot keep its spans on
 * one path and silently lose them on the other. The clone is the same
 * promise `checkpoint()` makes about history: a persistence layer never gets
 * a reference into the live heap.
 *
 * @internal
 */
export function foldedSpansOf(state?: Partial<AgentState>): readonly FoldedSpan[] | undefined {
  const spans = state?.foldedSpans;
  if (spans === undefined || spans.length === 0) return undefined;
  return structuredClone(spans) as readonly FoldedSpan[];
}

/**
 * The findings ledger for a checkpoint (9.101.0) — `foldedSpansOf`'s twin:
 * one reader for `checkpoint()` and the crash carrier, `undefined` when the
 * run recorded no rows (so the key stays absent), and a detached copy
 * otherwise, never a reference into the live heap.
 *
 * @internal
 */
export function findingsLedgerOf(state?: Partial<AgentState>): FindingsLedger | undefined {
  const ledger = state?.findingsLedger;
  if (ledger === undefined || ledger.length === 0) return undefined;
  return structuredClone(ledger) as FindingsLedger;
}

/**
 * `.answerReview()`'s checkpoint field from live state — one reader for
 * `checkpoint()` and the crash carrier: the latch, and the review's carrier
 * when its request did not complete. Absent unless the latch is spent.
 *
 * @internal
 */
export function answerReviewCheckpointOf(
  state?: Partial<AgentState>,
): AnswerReviewCheckpoint | undefined {
  if (state?.answerReviewSpent !== true) return undefined;
  const pending = state.evidenceRecovery;
  return {
    spent: true,
    ...(pending !== undefined &&
      pending.kind === 'answer-review' &&
      state.evidenceRecoveryUsed !== true && { pending: { instruction: pending.instruction } }),
  };
}

/**
 * `.answerReview()`'s field read off a STORED checkpoint — own data only,
 * exactly `{ spent: true, pending?: { instruction } }` with a bounded
 * instruction. Throws a `TypeError` on anything else; `undefined` when absent.
 *
 * @internal
 */
export function answerReviewCheckpointFrom(value: object): AnswerReviewCheckpoint | undefined {
  const invalid = (): never => {
    throw new TypeError(
      '[resumeOnError] checkpoint answerReview must be { spent: true } with an optional bounded pending instruction.',
    );
  };
  const slot = Object.getOwnPropertyDescriptor(value, 'answerReview');
  if (slot === undefined) return undefined;
  if (!slot.enumerable || !('value' in slot)) return invalid();
  const raw: unknown = slot.value;
  if (raw === undefined) return undefined;
  const plain = (v: unknown, keys: readonly string[]): v is Record<string, unknown> => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    const prototype = Object.getPrototypeOf(v);
    if (prototype !== null && prototype !== Object.prototype) return false;
    return Reflect.ownKeys(v).every((k) => typeof k === 'string' && keys.includes(k));
  };
  if (!plain(raw, ['spent', 'pending']) || raw.spent !== true) return invalid();
  if (raw.pending === undefined) return { spent: true };
  const pending = raw.pending;
  if (
    !plain(pending, ['instruction']) ||
    typeof pending.instruction !== 'string' ||
    pending.instruction.length === 0 ||
    pending.instruction.length > MAX_EVIDENCE_RECOVERY_CHARS
  )
    return invalid();
  return { spent: true, pending: { instruction: pending.instruction } };
}
