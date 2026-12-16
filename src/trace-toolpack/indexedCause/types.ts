import type { LogAddress } from 'foottrace';
import type { ArtifactMeta, ArtifactScope } from '../../artifacts/types.js';
import type { TraceCauseArtifacts } from '../causeTypes.js';

// Structural public boundary: older peers can still load the existing doors
// and type-check the existing recording API without the optional SQLite port.
/** Synchronous SQLite connection supplied and closed by the host. */
export interface RecordedCauseDatabase {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...values: (string | number)[]): { readonly changes: number | bigint };
    get(...values: (string | number)[]): unknown;
  };
}

/** The producer's exact receipt. Keep it on the server with the recording. */
export interface RecordedCauseRef {
  readonly address: LogAddress;
  readonly revision: string;
  readonly commits: number;
  readonly digest: string;
}

/** A page coordinate. A writer search has a key and an exclusive boundary. */
export interface RecordedCauseAccess {
  readonly address: LogAddress;
  readonly revision: string;
  readonly commitIdx?: number;
  readonly runtimeStageId?: string;
  readonly key?: string;
  readonly before?: number;
}

export interface OpenIndexedCauseOptions {
  readonly db: RecordedCauseDatabase;
  /** Limit a single fanout before applying the tool's total budgets. Default 8, range 1..64.
   * Additional dependencies are reported as a gap. */
  readonly maxEdgesPerNode?: number;
  /** Trusted receipt from this recording's filing. Never a model parameter. */
  readonly ref: RecordedCauseRef;
  /** Current caller's verified scope and currently resolving index ticket. */
  readonly scope: ArtifactScope;
  readonly ticket: ArtifactMeta;
  /** Recheck the current grant, expiry and retention on every page access.
   * Only a synchronous literal true permits a read. */
  readonly permit: (
    request: RecordedCauseAccess,
    context: { readonly signal: AbortSignal },
  ) => boolean;
}

export interface IndexedCauseGap {
  readonly status: 'unknown';
  readonly reason:
    | 'unsupported'
    | 'invalid-data'
    | 'unavailable'
    | 'cancelled'
    | 'not-collected'
    | 'stale';
}

export type IndexRecordedCauseResult =
  | IndexedCauseGap
  | {
      readonly status: 'ready';
      readonly ref: RecordedCauseRef;
      /** Producer-only report for the requested field's last unique write.
       * Absent if unavailable. Names are literal read keys without an
       * earlier exact path write, never evidence that a value was absent. */
      readonly inputs?: {
        readonly key: string;
        readonly commitIdx: number;
        readonly runtimeStageId: string;
        readonly noEarlierWrite: readonly string[];
      };
    };

export type RecordedCauseTarget =
  | IndexedCauseGap
  | {
      readonly status: 'ready';
      readonly nodeId: string;
    };

export type OpenIndexedCauseResult =
  | IndexedCauseGap
  | {
      readonly status: 'ready';
      /** Backward-only graph for traceCauseTools. Never certifies a unique cause. */
      readonly cause: TraceCauseArtifacts;
      /** Resolve the most recent recorded writer of a top-level key without
       * scanning the log. The host chooses the keys it is willing to expose. */
      latestWriter(key: string, signal?: AbortSignal): Promise<RecordedCauseTarget>;
    };
