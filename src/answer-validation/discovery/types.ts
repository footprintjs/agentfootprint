import type {
  FinderSpec,
  FindingAssessment,
  FindingReceipt,
  FindingRequest,
  FinderSelection,
} from './policy/index.js';
import type { SavedFindingProof } from './replay/types.js';

export type FindingAction = Exclude<FindingAssessment['recovery'], 'stop' | 'ask'>;
export interface FindingRead {
  readonly request: FindingRequest;
  readonly finder: FinderSpec;
  readonly scope: string;
  readonly action: 'initial' | FindingAction;
  /** Previous host result to repair. Never concatenate overlapping result sets. */
  readonly previous?: string;
}

export interface FindingGrant {
  readonly effects: 'read';
  readonly revision: string;
  /** Stable host identity of the effective read (including filters and mapping). */
  readonly inputId: string;
  /** Integer charge against this turn's host-defined budget. */
  readonly cost: number;
}

export interface FindingHost {
  /** Recheck caller, scope, binding, operation, source revision and charge synchronously. */
  authorize(read: FindingRead): FindingGrant | undefined;
  /** Normal host tool dispatch. Return the projected receipt of this exact served result. */
  dispatch(
    read: FindingRead,
    grant: FindingGrant,
    signal?: AbortSignal,
  ): Promise<{
    readonly resultId: string;
    readonly inputId: string;
    readonly receipt: FindingReceipt;
  }>;
  /** Current permission to interpret and release a result. Never inferred from dispatch. */
  canUse(read: FindingRead, occurrence: string): boolean;
}

export interface FindingPlan {
  readonly requests: readonly FindingRequest[];
  readonly finders: readonly FinderSpec[];
  readonly budget: { readonly reads: number; readonly cost: number; readonly deadlineMs: number };
  /** No extra reads by default. At most one approved follow-up per requested fact. */
  readonly recovery?: readonly FindingAction[];
  /** Review retains safe partials. Strict withholds all fields on any unresolved fact. */
  readonly delivery?: 'review' | 'strict';
}

export type FindingStop =
  | 'budget'
  | 'denied'
  | 'cancelled'
  | 'expired'
  | 'invalid-result'
  | 'repeated-input'
  | 'read-error';
export interface FindingField {
  readonly id: string;
  readonly status: FindingAssessment['status'];
  readonly reason: FindingAssessment['reason'] | FinderSelection['reason'] | FindingStop;
  readonly stopped?: FindingStop;
  /** Observed counts only. This never asserts a computed measurement. */
  readonly observations: readonly {
    readonly scope: string;
    readonly matches: number;
    readonly usable: number | null;
  }[];
}

export interface FindingReport {
  readonly delivery: 'verified' | 'review' | 'withheld';
  /** The complete safe projection, never an unverified draft. */
  readonly fields: readonly FindingField[];
  /** Private host storage only. Do not pass to the model or concatenate into chat. */
  readonly proofs: readonly SavedFindingProof[];
  readonly reads: number;
  readonly cost: number;
}
