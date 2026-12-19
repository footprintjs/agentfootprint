/** A lookup's host-issued occurrence belongs to one scope of this request. */
export interface FindingProofReference {
  readonly scope: string;
  readonly occurrence: string;
}

/** Retain separately from the saved record. The application must trust the pin's origin. */
export interface FindingProofPin {
  readonly runId: string;
  readonly sha256: string;
  readonly factId: string;
  readonly revision: string;
  readonly scopes: readonly string[];
  readonly references: readonly FindingProofReference[];
}

/** A bounded projection of one native finding flow. Store the record privately. */
export interface SavedFindingProof {
  readonly pin: FindingProofPin;
  readonly record: string;
}

/** The host checks this result, each requested scope and each retained occurrence. */
export interface FindingProofAccess {
  readonly runId: string;
  readonly sha256: string;
  readonly factId: string;
  readonly revision: string;
  readonly scope?: string;
  readonly occurrence?: string;
}

/** Bind one trusted result, a read-only store and a current, synchronous permission check. */
export interface FindingProofHost {
  readonly pin: FindingProofPin;
  readonly read: (pin: FindingProofPin) => string | undefined | Promise<string | undefined>;
  readonly authorize: (reference: FindingProofAccess) => boolean;
}

/** One link from the saved writer to an executed parent. */
export interface FindingProofLink {
  readonly step: string;
  readonly kind: 'data' | 'control';
  readonly via?: string;
}

/** One permitted decision or observation. Its parents are navigable within this pin only. */
export interface FindingProofStep {
  readonly status: 'recorded';
  readonly id: string;
  /** Native zero-based commit index in this finding run only. Absent from older proofs. */
  readonly commitIdx?: number;
  readonly stage: string;
  readonly facts: Readonly<Record<string, string | boolean | number | null | readonly string[]>>;
  readonly parents: readonly FindingProofLink[];
}

/** An unavailable or incomplete record never proves that a search was empty. */
export type FindingProofResult =
  | FindingProofStep
  | { readonly status: 'unavailable' }
  | { readonly status: 'unknown'; readonly reason: 'incomplete-evidence' };
