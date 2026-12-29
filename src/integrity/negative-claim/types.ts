/**
 * types — the negative-claim checker's vocabulary: what it is handed (one run leg's calls, in
 * order) and what it files (rows of identities and codes — never a value, never a sentence).
 *
 * Role: integrity/ layer (L3), types only. The record's shapes are #199's: the composed row
 * (`semantics/coverage/composedCoverage.ts` · `ComposedCoverage`) and the declaration
 * (`semantics/coverage/search/types.ts` · `ToolSearch`).
 */

import type { Disposition } from '../disposition/types.js';
import type { ComposedCoverage, ComposedItem } from '../../semantics/coverage/composedCoverage.js';
import type { ToolSearch } from '../../semantics/coverage/search/types.js';
import type { TextSpan } from './units.js';

/** A registered tool as the checker reads it: its name, and its `search` when it declares one. */
export interface SearchTool {
  readonly name: string;
  readonly search?: ToolSearch;
}

/** What the tool-call ledger says of a call (`answer-validation/types.ts · AnswerToolCall`). */
export type LedgerOutcome = 'ok' | 'error' | 'not-run';

/** What a call returned, read by the record's one reader (`core/agent/emptiness.ts`). */
export type ReadEmptiness =
  | 'declared-absent'
  | 'undeclared-empty'
  | 'non-empty'
  | 'clarify'
  | 'unknown';

/**
 * One call of the record, in the order the calls were made. Whether a call READ is the caller's
 * to say (`effect`); the checker classifies no tool itself.
 */
export interface TurnCall {
  /** The library-minted result identity, `claim-result/<ns>/<runId>/<ordinal>`. */
  readonly resultId: string;
  /** The provider's call id — descriptive only; it never selects a call. */
  readonly toolCallId?: string;
  readonly toolName: string;
  /** The conversation turn the call ran in. */
  readonly turn: number;
  /**
   * The caller's effect class: `read` for a call that only reads (a `search` tool, the `among`
   * path, a future read-only declaration). Undeclared = `not-read`: a call that may have written.
   */
  readonly effect?: 'read' | 'not-read';
  /** The batch (iteration) it was dispatched in; calls of one batch have no order. */
  readonly batch: number;
  /** Handed to `execute` — a call refused before dispatch (a schema refusal) never ran. */
  readonly dispatched: boolean;
  readonly outcome: LedgerOutcome;
  /** The arguments as sent, after the inputs layer's fill. */
  readonly arguments: Readonly<Record<string, unknown>>;
  /** What the call returned — present when it ran and returned. */
  readonly emptiness?: ReadEmptiness;
  /** How many rows it returned, as the record counted them. */
  readonly rows?: number;
  /** The rows it read, as plain records — only their identity and filtered fields are read. */
  readonly rowsRead?: readonly Readonly<Record<string, unknown>>[];
  /** Row values survived the final model-result projection unchanged. Only permits display,
   * never supplies evidence; absent on older checkpoints and transformed/hidden results. */
  readonly rowsMayDisplay?: true;
  /** Display only. Never a member of the tool's composed proof or its gaps. */
  readonly applicationLimits?:
    | 'omitted'
    | {
        readonly notChecked: readonly string[];
        readonly cannotCover: readonly string[];
      };
  /** The column that names a row (`resultColumns`' id column); else a fact's `entity`. */
  readonly idColumn?: string;
  /** The composed row (#199's `ComposedCoverage`) — present when a `search` tool's call returned. */
  readonly row?: ComposedCoverage;
  /** The composed executed scope of a call that has no row (it did not return). */
  readonly scope?: readonly ComposedItem[];
  /** A redaction policy kept a key the check reads out of the record. */
  readonly keptOut?: true;
  /** When the read ran, for a dated stale-turn note. */
  readonly readAt?: string;
}

/** The record one check reads: the turn's calls and the declarations behind them. */
export interface TurnRecord {
  /**
   * The recording the answer belongs to (its namespace) and the leg it was written in. A read
   * of an earlier leg of the SAME turn (a pause between) is this turn's read: currency is keyed
   * on namespace and turn, never on the run id.
   */
  readonly leg: { readonly namespace: string; readonly runId: string };
  readonly turn: number;
  /** The turn's clock (the time layer's injected `now`) — no clock is ever read. */
  readonly clock: string;
  /** Every call the record holds, in the order they were made. */
  readonly calls: readonly TurnCall[];
  /** `toolCallLedger.complete` — false when a call may be missing. */
  readonly ledgerComplete: boolean;
  readonly tools: Readonly<Record<string, SearchTool>>;
}

// ─── the typed door ──────────────────────────────────────────────────────

export type NegativeKind = 'none' | 'not-found' | 'complete';

export type TypedVerdict =
  | 'established'
  | 'contradicted-by-rows'
  | 'wider-search-has-rows'
  | 'search-incomplete'
  | 'superseded-by-write'
  | 'later-read-failed'
  | 'citation-unresolved'
  | 'cited-call-undeclared'
  | 'coverage-unverified'
  | 'call-not-read'
  | 'kind-mismatch'
  | 'undeclared-empty'
  | 'evidence-kind-undetermined'
  | 'about-mismatch'
  | 'record-incomplete'
  | 'stale-turn'
  | 'too-many-claims';

/** Internal comparison stages; omitted keeps the historical explicit checker. */
export type CitationInterpretation = 'kind-only' | 'evidence-owned';

/** When a stale read was made. */
export interface StaleSince {
  readonly turn: number;
  readonly readAt?: string;
}

/** The typed row: identities and codes only (design § 5.4). */
export interface TypedNegativeRow {
  readonly id: string;
  readonly path: string;
  readonly index: number;
  readonly kind: NegativeKind | 'unknown';
  readonly code: TypedVerdict;
  readonly disposition: Disposition;
  readonly tools: readonly string[];
  readonly results: readonly string[];
  readonly staleSince?: StaleSince;
}

/** The library's statement of an established claim — delivered beside the row, never on it. */
export interface NegativeStatement {
  readonly text: string;
  readonly clauses: readonly string[];
  readonly version: string;
}

export interface TypedJudgement {
  readonly row: TypedNegativeRow;
  readonly statement?: NegativeStatement;
}

// ─── the prose door ──────────────────────────────────────────────────────

/** Closed vocabulary, in the stable order used by the prose judge and checkpoint admission. */
export const PROSE_NOTES = [
  'record-incomplete',
  'stale-turn',
  'entity-unresolved',
  'subject-unmatched',
  'contradicted-by-rows',
  'readings-disagree',
  'call-not-read',
  'coverage-unverified',
  'declaration-overclaimed',
  'empty-undeclared',
  'clarify-open',
  'rows-undecided',
  'scope-wider',
  'coverage-gap',
  'gap-relevance-unknown',
  'cap-reached',
  'paged',
  'partial',
  'ranking',
  'search-incomplete',
  'period-not-held',
  'period-partly-held',
  'period-unknown',
  'period-undeclared',
  'later-read-failed',
  'superseded-by-write',
] as const;
export type ProseNote = (typeof PROSE_NOTES)[number];

/**
 * The claim kinds a prose claim row may carry, and (below) the codes a note
 * row may carry. Constants, not bare unions, because two places must agree:
 * the row types here and checkpoint admission
 * (`core/agent/findings/negativeProse.ts` · `negativeProseRowIsWellFormed`).
 * A member added to a union alone compiled, and then every saved checkpoint
 * holding a row with it refused to resume.
 */
export const PROSE_CLAIM_KINDS = ['none', 'complete'] as const;

/** The codes a prose note row may carry — see {@link PROSE_CLAIM_KINDS}. */
export const PROSE_NOTE_CODES = [
  'in-code-block',
  'language-unsupported',
  'too-many-claims',
  'input-limit',
  'no-read',
] as const;

/** One prose claim, noted. Observe-only: nothing withholds; a claim may carry no note. */
export interface ProseClaimRow {
  readonly kind: 'negative-claim';
  readonly field: string;
  readonly claim: (typeof PROSE_CLAIM_KINDS)[number];
  readonly span: TextSpan;
  readonly phraseId: string;
  readonly packVersion: string;
  readonly notes: readonly ProseNote[];
  /** The result identities of the reads the claim resolved to. */
  readonly results: readonly string[];
  /** A fallback's candidate — never a binding. */
  readonly candidates?: readonly string[];
  readonly staleSince?: StaleSince;
}

/** An unjudged unit, or a whole-text note when the claim count exceeds the field limit. */
export interface ProseNoteRow {
  readonly kind: 'negative-claim-note';
  readonly field: string;
  readonly code: (typeof PROSE_NOTE_CODES)[number];
  readonly span: TextSpan;
  readonly packVersion: string;
  readonly phraseId?: string;
}

export type ProseRow = ProseClaimRow | ProseNoteRow;
