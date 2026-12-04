import type {
  MEMORY_TYPES,
  MemoryFlavor,
  MemoryTiming,
  SnapshotProjection,
  Strategy,
  TopKStrategy,
} from './define.types.js';
import type { MemoryIdentity } from './identity/index.js';
import type { RetrievalRecording } from './retrieval/types.js';
import type { MemoryStore } from './store/index.js';
import type { MemoryNamespaceScope, MemoryWriteOptionsConfig } from './store/writeOptions.js';

// ─── DefineMemoryOptions — what consumers PASS to defineMemory() ────

/**
 * Common options for every memory type. Type-specific options layer on
 * top via discriminated `type` field in the next overload set (Step 2).
 */
export interface DefineMemoryOptionsBase {
  readonly id: string;
  readonly description?: string;
  readonly store: MemoryStore;
  readonly strategy: Strategy;
  readonly timing?: MemoryTiming;
  // NOTE (7.20.0): `asRole?: ContextRole` used to sit here. Removing it
  // is what makes TypeScript report the declaration at the keystroke;
  // `defineMemory` throws for JavaScript callers and casts. See
  // `./asRoleRefusal.ts` for why it is refused rather than honoured.
  // NOTE: `redact?: MemoryRedactionPolicy` sat here too — reserved, typed, and
  // read by nothing. Removing it makes TypeScript report it at the keystroke;
  // `defineMemory` throws for JavaScript callers. See `./redactRefusal.ts`
  // for why it is refused rather than implemented.

  /**
   * Read and write under THIS namespace instead of the run's identity
   * (8.8.0). See `MemoryDefinition.corpus`.
   */
  readonly corpus?: MemoryIdentity;

  /**
   * Build a read-only memory (8.8.0): no write subflow is compiled, so
   * nothing this memory sees is ever stored back.
   *
   * The reason it exists: a retrieval corpus and a conversation log are
   * two different things sharing one pipeline. Writing the conversation
   * into the corpus makes the user's own question the best-scoring
   * "document" in it. `defineRAG` sets this.
   */
  readonly readOnly?: boolean;

  /** Which claim the injected block makes. See `MemoryDefinition.flavor`. */
  readonly flavor?: MemoryFlavor;

  /**
   * What every write of this memory asks the store to do with it — today
   * `extraction: 'skip'`, which keeps the writes out of long-term extraction.
   *
   * Checked here, before any turn runs: an option the store does not declare in
   * `MemoryStore.writeOptions` is refused by name. Refused with `readOnly` too —
   * a memory that never writes has nothing to apply them to.
   */
  readonly writeOptions?: MemoryWriteOptionsConfig;

  /**
   * The namespace scope of this memory — usually one tenant's — for its writes
   * AND its reads: `(identity) => ({ tenantid: … })`, resolved from the run's
   * identity and from nothing else (never the message, the model or a tool).
   *
   * Writes are filed under it (`MemoryWriteOptions.namespaceScope`) and every
   * search is confined to it (`SearchOptions.namespaceScope`), so a scope can
   * never make a later read see another tenant's records. Allowed on a
   * `readOnly` memory — the one that reads what the service extracted. Checked
   * here, before any turn runs: a store that does not declare `'namespaceScope'`
   * in `MemoryStore.writeOptions` is refused by name. A scope that comes back
   * empty or malformed refuses that write or search.
   */
  readonly namespaceScope?: MemoryNamespaceScope;
}

export interface DefineEpisodicOptions extends DefineMemoryOptionsBase {
  readonly type: typeof MEMORY_TYPES.EPISODIC;
  /** One bounded, redacted host declaration on the completed assistant entry. */
  readonly turnFacts?: import('./turnFacts/index.js').EpisodicTurnFactsSource;
  /** Keep retrieval evidence and attachment events free of passage text. */
  readonly recording?: RetrievalRecording;
}

export type DefineSemanticOptions = DefineMemoryOptionsBase & {
  readonly type: typeof MEMORY_TYPES.SEMANTIC;
} & (
    | { readonly strategy: TopKStrategy; readonly recording?: RetrievalRecording }
    | { readonly recording?: never }
  );

export interface DefineNarrativeOptions extends DefineMemoryOptionsBase {
  readonly type: typeof MEMORY_TYPES.NARRATIVE;
}

export interface DefineCausalOptions extends DefineMemoryOptionsBase {
  readonly type: typeof MEMORY_TYPES.CAUSAL;
  /** Slice of the snapshot to inject. Default `DECISIONS`. */
  readonly projection?: SnapshotProjection;
}

/** Discriminated by `type`. The factory uses this to pick the pipeline. */
export type DefineMemoryOptions =
  | DefineEpisodicOptions
  | DefineSemanticOptions
  | DefineNarrativeOptions
  | DefineCausalOptions;
