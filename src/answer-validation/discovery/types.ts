import type { FindingInvestigation, InvestigationTest } from './investigation/types.js';
import type {
  FinderSpec,
  FindingAssessment,
  FindingReceipt,
  FindingRequest,
  FinderSelection,
} from './policy/index.js';
import type { SavedFindingProof } from './replay/types.js';

export type FindingAction = Exclude<FindingAssessment['recovery'], 'stop' | 'ask'>;

/** A pinned, read-only view of the exact observation that left a gap. */
export interface RecoveryContext {
  readonly request: FindingRequest;
  readonly finder: FinderSpec;
  readonly assessment: FindingAssessment;
  readonly receipt: FindingReceipt;
}

/** Propose a route for this gap. Only next-scope can change the scope. */
export type RecoveryChoice =
  | 'default'
  | 'stop'
  | 'ask'
  | { readonly action: FindingAction; readonly scope: string };

/** Trusted, synchronous policy. Use stable, non-sensitive labels in saved decisions. */
export interface RecoveryStrategy {
  readonly id: string;
  readonly version: string;
  readonly priority: number;
  readonly matches: (context: RecoveryContext) => boolean;
  readonly choose: (context: RecoveryContext) => RecoveryChoice;
}

/** Pin one requested fact to a specific eligible policy. No implicit fallback. */
export interface RecoveryOverride {
  readonly factId: string;
  readonly strategy: string;
  readonly version: string;
}

/** A proposed recovery. Only a separate, successful dispatch establishes that it ran. */
export interface RecoveryDecision {
  readonly strategyMode: 'builtin' | 'auto' | 'override';
  readonly strategyOutcome:
    | 'selected'
    | 'ambiguous'
    | 'missing'
    | 'inapplicable'
    | 'error'
    | 'invalid';
  readonly strategyId?: string;
  readonly strategyVersion?: string;
  readonly defaultRecovery: FindingAction;
  readonly recovery: FindingAssessment['recovery'];
}

export interface FindingRead {
  readonly challenge?: InvestigationTest;
  readonly request: FindingRequest;
  readonly finder: FinderSpec;
  readonly scope: string;
  readonly action: 'initial' | FindingAction;
  /** Previous host result to repair. Never concatenate overlapping result sets. */
  readonly previous?: string;
  /** Use this identity to select an approved implementation in the host dispatcher. */
  readonly recoveryStrategy?: { readonly id: string; readonly version: string };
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
  readonly investigation?: FindingInvestigation;
  /** Optional host-only code. Registration does not grant a read. */
  readonly recoveryStrategies?: readonly RecoveryStrategy[];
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
  readonly recoveryOverrides?: readonly RecoveryOverride[];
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
  /** Requested places with accepted receipts, including failed and incomplete reads. */
  readonly readScopes: readonly string[];
  /** Requested places never dispatched. Unconfirmed model proposals expose no names. */
  readonly unreadScopes: readonly string[];
  /** Requested place associated with the assessment gap, when known. */
  readonly gapScope?: string;
  /** A dispatch without an accepted receipt. Execution remains unknown. */
  readonly unconfirmedScope?: string;
  /** Available for configured strategies when an eligible recovery was considered. */
  readonly recoveryDecision?: RecoveryDecision;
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
