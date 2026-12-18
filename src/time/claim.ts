/** A single half-open interval. Both bounds must be ISO instants with offsets. */
export interface TimeClaimRange {
  readonly from: string;
  readonly to: string;
}

/** A host's typed reading of the actual answer, not a forecast of what it should say. */
export interface TimeClaimProjection extends TimeClaimRange {
  /** UTF-16 index of the duration numeral in the draft, only when stated explicitly. */
  readonly durationStart?: number;
}

/** The unique tool occurrence in this turn. Provider call IDs alone can repeat. */
export interface TimeClaimOccurrence {
  readonly toolCallId: string;
  readonly callOccurrenceKey: readonly [number, number, number, number, number];
}

/** Declare ONE interval claim. The host binds its subject and measurement at this revision. */
export interface TimeClaimBinding {
  /** Stable non-sensitive identifier for this claim in the assessment and check event. */
  readonly id: string;
  readonly tool: string;
  readonly subject: string;
  readonly metric: string;
  readonly unit: string;
  readonly aggregation: string;
  readonly revision: string;
}

/** Synchronous callbacks receive the same frozen binding on each attempt.
 * Its opaque id is the only field from the binding stored in the verdict. */
export interface TimeClaimOptions extends TimeClaimBinding {
  /** Confirm current access and this exact occurrence's binding to the declared measurement. */
  readonly allowed: (call: TimeClaimOccurrence, binding: TimeClaimBinding) => boolean;
  /** Project only this same claim. Return null for explicit absence or undefined for unrecognized wording. */
  readonly read: (
    draft: string,
    binding: TimeClaimBinding,
  ) => TimeClaimProjection | null | undefined;
  /** Supply when continuous observations are required. Unknown samples cannot establish them. */
  readonly samples?: (
    call: TimeClaimOccurrence,
    binding: TimeClaimBinding,
  ) => TimeClaimRange | undefined;
}

/** An interval comparison, never a certification of the reading or the whole answer. */
export interface TimeClaimDecision extends Partial<TimeClaimOccurrence> {
  readonly id: string;
  readonly status: 'supported' | 'overclaim' | 'not-checked';
  readonly reason: string;
  readonly asked?: TimeClaimRange;
  readonly read?: TimeClaimRange;
  readonly held?: TimeClaimRange;
  readonly claimed?: TimeClaimRange;
  readonly samples?: TimeClaimRange;
  readonly line?: string;
  readonly repair?: 'repaired' | 'removed' | 'unresolved' | 'unconfirmed';
}

/** Bound the opaque public label separately from the trusted host binding. */
export function isTimeClaimId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(value);
}
