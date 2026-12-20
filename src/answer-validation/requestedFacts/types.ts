/**
 * The host declares the facts for this request. Confirmation applies to the whole list.
 * @inline
 */
export interface RequestedFacts {
  /** Opaque revision. Change it when the request, scope or grant changes. */
  readonly requestId: string;
  readonly source: 'app' | 'user-confirmed' | 'model-proposed';
  /** One to 32 distinct top-level fields declared with .claims(). */
  readonly items: readonly RequestedFact[];
  /** Default label. Withhold also requires an enforcing validator. */
  readonly onGap?: 'label' | 'withhold';
}

/** @inline */
export interface RequestedFact {
  /** Non-sensitive answer key, not the subject or the measured value. */
  readonly field: string;
  readonly origin: 'app' | 'user' | 'model';
  /** The host's scoped comparison of this field at its exact JSON Pointer. */
  readonly checkId: string;
  /** If set, require a single successful call of this tool in this run. */
  readonly tool?: string;
  /** An independent host check at the same path for this time scope. */
  readonly time?: { readonly scope: string; readonly checkId: string };
}

/**
 * Coverage of the declared list in the typed answer. Check rendered text separately.
 * @inline
 */
export interface RequestedFactsReport {
  readonly source: RequestedFacts['source'];
  /** Number of fields the source listed, including ones with no comparison. */
  readonly count: number;
  readonly status: 'covered' | 'partial' | 'provisional';
  readonly items: readonly RequestedFactResult[];
  /** Native checks shared by the covered fields of a targeted served result. */
  readonly targetCheckIndices?: readonly number[];
  /** Binds the role and identity of each retained comparison to this candidate.
   * An integrity check for replay, never a substitute for trusted storage. */
  readonly bindingDigest?: string;
}

/** @inline */
export interface RequestedFactResult {
  readonly field: string;
  readonly origin: RequestedFact['origin'];
  readonly status: 'supported' | 'omitted' | 'unknown' | 'unverified' | 'contradiction';
  /** Index in the same report's checks. Absent when no row matched the exact id and path. */
  readonly checkIndex?: number;
  /** The claim decision alongside a supported value. It cannot verify one. */
  readonly claimIndex?: number;
  readonly timeCheckIndex?: number;
  /** Retains the identities of the value and period checks for a scoped absence. */
  readonly noMatchDigest?: string;
  /** A nonblank reason accompanied an explicit unknown. The text stays out. */
  readonly explained?: boolean;
  readonly lookup?: 'returned' | 'no-lookup' | 'not-run' | 'failed' | 'unavailable' | 'no-match';
  readonly time?: 'supported' | 'contradiction' | 'unknown';
}
