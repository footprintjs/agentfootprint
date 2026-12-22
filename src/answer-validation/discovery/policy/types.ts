import type { AnswerNegativesPayload } from '../../../events/payloads.js';

/** The host names a source contract, a predicate and a closed set of required scopes. */
interface FindingContract {
  readonly task: string;
  /** The required finder version. No fallback across versions. */
  readonly version: string;
  readonly metric: string;
  readonly intent: 'existence' | 'measurement';
  readonly revision: string;
  readonly unit: string;
  readonly predicate: string;
  /**
   * Required places in request order. Use names the question supplied or the app
   * authorized for display. A finder reads at most two places per fact, so three
   * or more required scopes can never establish `absent-in-scope`.
   */
  readonly scopes: readonly string[];
}

/** A single fact pinned before discovery. Only the host can establish its origin. */
export interface FindingRequest extends FindingContract {
  readonly id: string;
  readonly origin: 'app' | 'user-confirmed' | 'model-proposed';
  readonly subject: string;
  /** Half-open requested interval, in Unix milliseconds. */
  readonly window: { readonly start: number; readonly end: number };
  /** Maximum age of the source snapshot at the pinned clock. */
  readonly maxAgeMs?: number;
}

/** Metadata only. The host retains the executable route and rechecks access before each read. */
export interface FinderSpec extends FindingContract {
  readonly id: string;
  readonly tool: string;
  /** Greatest priority wins among exact matches. A tie remains unresolved. */
  readonly priority: number;
}

export type FinderSelection =
  | { readonly kind: 'selected'; readonly reason: 'exact-match'; readonly finder: FinderSpec }
  | {
      readonly kind: 'unresolved';
      readonly reason:
        | 'invalid-request'
        | 'confirm-request'
        | 'invalid-catalog'
        | 'missing-finder'
        | 'ambiguous-finder';
    };

/** Trusted projection of one executed read. Every field describes the effective search. */
export interface FindingReceipt {
  readonly requestId: string;
  readonly scope: string;
  readonly subject: string;
  readonly metric: string;
  readonly unit: string;
  readonly predicate: string;
  readonly revision: string;
  readonly window: FindingRequest['window'];
  /** Library-minted result identity. Never a provider call id or an array index. */
  readonly occurrence: string;
  readonly tool: string;
  readonly authorized: boolean;
  readonly identity: 'bound' | 'ambiguous' | 'unresolved';
  readonly outcome: 'returned' | 'failed';
  readonly transient?: boolean;
  /** Source snapshot time in Unix milliseconds. */
  readonly observedAt?: number;
  /** Counts share a single basis, such as distinct intervals. Omission never means zero. */
  readonly examined?: number;
  readonly matches?: number;
  readonly usable?: number;
  readonly complete?: boolean;
  readonly gaps?: boolean;
  readonly conflict?: boolean;
  /** The typed negative check for this occurrence and predicate, from the trusted run. */
  readonly negative?: AnswerNegativesPayload['checks'][number];
}

export type FindingReason =
  | 'invalid-request'
  | 'confirm-request'
  | 'wrong-record'
  | 'unavailable'
  | 'read-failed'
  | 'transient-failure'
  | 'ambiguous-identity'
  | 'unresolved-identity'
  | 'conflicting-evidence'
  | 'conflict-unchecked'
  | 'freshness-unverified'
  | 'stale-reading'
  | 'unmeasured'
  | 'incomplete-coverage'
  | 'missing-calculation-inputs'
  | 'no-verified-match'
  | 'unchecked-scope'
  | 'direct-match'
  | 'check-measurement'
  | 'established';

/** A proposal only. Neither a grant to execute a recovery nor a verdict on an answer. */
export interface FindingAssessment {
  readonly status: 'found' | 'partial' | 'absent-in-scope' | 'unknown';
  readonly reason: FindingReason;
  readonly recovery:
    | 'stop'
    | 'ask'
    | 'next-scope'
    | 'resolve-identity'
    | 'retry-same-scope'
    | 'read-missing-portion'
    | 'refresh'
    | 'find-inputs';
  /** The scope with a gap, or the next required scope when proposing another source. */
  readonly scope?: string;
}
