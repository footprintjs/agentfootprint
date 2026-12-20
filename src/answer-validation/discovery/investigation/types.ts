import type { FindingRequest } from '../policy/types.js';
import type { FindingProofPin } from '../replay/types.js';

export type SourceRole = 'goal' | 'target' | 'coverage' | 'order' | 'lead';
/** A request-local reference. No prompt, arguments, values, or chain of thought. */
export interface InvestigationSource {
  readonly id: string;
  readonly occurrence: string;
  readonly kind: 'user' | 'history' | 'policy' | 'result' | 'note' | 'assumption';
  readonly role: SourceRole;
  /** Applicability to this fact, attested by the host. */
  readonly active: boolean;
  readonly supplied: boolean;
}
export interface InvestigationBasis {
  readonly factId: string;
  readonly revision: string;
  readonly call: string;
  readonly sources: readonly InvestigationSource[];
  /** Required only for a model proposal. A citation never grants a permission. */
  readonly proposal?: {
    readonly call: string;
    readonly citations: Readonly<Partial<Record<SourceRole, string>>>;
  };
}
export interface InvestigationTrace {
  readonly version: 1;
  readonly context: 'active' | 'superseded' | 'missing' | 'restricted';
  readonly hypothesis: 'scope-gap' | 'identity-gap' | 'measurement-gap' | 'none';
  readonly evidence: 'match' | 'scoped-absence' | 'incomplete' | 'unavailable';
  readonly correction: 'preserved' | 'updated' | 'clarify' | 'withheld' | 'unresolved';
}
export interface InvestigationTest {
  readonly hypothesis: InvestigationTrace['hypothesis'];
  readonly predicts: 'another-match' | 'bound-identity' | 'usable-observation';
}
export interface FindingDraft {
  readonly factId: string;
  readonly revision: string;
  readonly runId: string;
  readonly candidate: string;
  readonly claim: 'present' | 'absent' | 'unknown';
}
export type FindingReviewReason =
  | 'closed'
  | 'busy'
  | 'invalid-draft'
  | 'repeated-draft'
  | 'access-revoked'
  | 'cancelled'
  | 'deadline'
  | 'not-released'
  | 'proof-unavailable'
  | 'proof-mismatch'
  | 'replacement-exhausted'
  | 'review-failed';

/** One executed branch of a scoped finding review. No free text or identifiers. */
export interface FindingReviewAttempt {
  readonly claim: FindingDraft['claim'];
  readonly evidence: InvestigationTrace['evidence'];
  readonly branch: 'accept' | 'gap' | 'repair' | 'block';
  readonly route: 'supported' | 'unresolved' | 'revise' | 'withheld';
}

/** Keep this reply beside the original trusted pin. Only replay may be shared with an authorized viewer. */
export interface FindingReviewRecord {
  readonly decision: {
    readonly route: FindingReviewAttempt['route'];
    readonly note?: 'match-recorded' | 'complete-negative' | 'incomplete-coverage' | 'unavailable';
    readonly revisit?: 'target' | 'coverage' | 'goal' | 'result';
    readonly investigation?: InvestigationTrace;
  };
  /** Host diagnostic only. Never forward this to the model. */
  readonly reason?: FindingReviewReason;
  readonly replay: {
    readonly version: 1;
    readonly attempts: readonly FindingReviewAttempt[];
    readonly stopped?: 'before-review' | 'during-review';
  };
}
export interface FindingReview {
  /** Only a pin. The associated proof remains in the host store. */
  readonly pin: FindingProofPin;
  readonly basis: InvestigationBasis;
  /** Alternative to check. Both methods share the same single replacement and deadline. */
  checkWithRecord?(draft: FindingDraft): Promise<FindingReviewRecord>;
  /** One initial draft and at most one distinct replacement. No business reads. */
  check(draft: FindingDraft): Promise<{
    readonly route: 'supported' | 'revise' | 'unresolved' | 'withheld';
    readonly note?: 'match-recorded' | 'complete-negative' | 'incomplete-coverage';
    /** Revisit this recorded role, without routing another operation. */
    readonly revisit?: 'target' | 'coverage' | 'goal' | 'result';
    readonly investigation?: InvestigationTrace;
  }>;
}
export interface FindingInvestigation {
  /** Supply approved roles and opaque occurrences before the first read. */
  bind(request: FindingRequest): InvestigationBasis;
  /** Check access and revision at use time. Must be synchronous. */
  current(basis: InvestigationBasis): boolean;
  /** Host-only, per invocation. Never pass this capability to the model. */
  retain?(review: FindingReview): void;
}
