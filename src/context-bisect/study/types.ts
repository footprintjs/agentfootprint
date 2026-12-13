import type {
  AblationRunner,
  AblationSpec,
  AblationVerdictKind,
  OutcomeComparator,
} from '../types.js';

/** Opaque, non-sensitive revisions supplied by the host. Change generation for a new sample set. */
export interface StudyScope {
  readonly scenario: string;
  readonly authorization: string;
  readonly request: string;
  readonly adapter: string;
  readonly model: string;
  readonly settings: string;
  readonly generation: string;
}

export interface StudyCounts {
  /** Includes hits and coalesced requests. */
  readonly logicalRequests: number;
  /** Actual runner entries, including failures. A runner can make several provider attempts. */
  readonly executions: number;
  readonly cacheHits: number;
}

export interface StudyComparison {
  /** Ordered removal relative to the unchanged control. */
  readonly specs: readonly AblationSpec[];
  /** Prior answer in text mode or a declared code in outcome mode. Never returned. */
  readonly reference: string;
  /** Per side, default 3. An explicit count must be a safe integer of at least 2. */
  readonly samples?: number;
  /** Named, independent domain decisions, or explicit strict equality. */
  readonly answerChanged: Readonly<Record<string, OutcomeComparator>> | 'exact';
  /** Bypass reads and writes to the study cache for this whole comparison. */
  readonly fresh?: boolean;
}

export interface StudyScore {
  readonly name: string;
  readonly baseline: { readonly samples: number; readonly flips: number };
  readonly baselineStable: boolean;
  readonly removal: { readonly samples: number; readonly flips: number };
  readonly verdict: AblationVerdictKind;
}

interface CommonOptions {
  /** Return the current revisions. A changed binding requires a new study. */
  readonly scope: () => StudyScope;
  /** Called once per cache miss, never for a hit. Only true permits runner entry. */
  readonly beforeRun?: (next: {
    readonly kind: 'ablation';
    readonly specs: readonly AblationSpec[];
    readonly rep: number;
    readonly runsUsed: number;
  }) => boolean | Promise<boolean>;
}

export interface TextStudyOptions extends CommonOptions {
  /** Explicit consent to reuse answer text in memory and through ordinary probes. */
  readonly mode: 'text';
  readonly runner: AblationRunner;
}

export interface OutcomeStudyOptions extends CommonOptions {
  readonly mode: 'outcome';
  /** Only these public categorical codes can enter the store. */
  readonly codes: readonly string[];
  readonly runner: (
    specs: readonly AblationSpec[],
    run: { readonly seed: number; readonly rep: number },
  ) => Promise<{ readonly outcome: string; readonly output?: string }>;
}

export interface RemovalStudy {
  /** Compare unchanged and removed runs once for all the named comparators. */
  compare(options: StudyComparison): Promise<readonly StudyScore[]>;
  /** Lifetime totals, independent of what an individual probe reports. */
  counts(): StudyCounts;
  /** Discard cached observations and invalidate pending reads. Counts are cumulative. */
  clear(): void;
}

export interface TextRemovalStudy extends RemovalStudy {
  /** Pass this to runAblationProbe, rerunWithoutSources or bisectCulprits. */
  readonly runner: AblationRunner;
}
