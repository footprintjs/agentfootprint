/**
 * indexCorpus — building the index is itself a flowchart, so the run explains
 * itself.
 *
 * Pattern: a footprintjs chart. Not "a function that logs" — the stages, the
 *          decision, the fan-out and the report are the real thing, and the
 *          commit log IS the indexing report.
 * Role:    rag/ layer. Step three, and the one that ties the other two to a
 *          store.
 * Emits:   `agentfootprint.embedding.generated` (`inputKind: 'document'`) per
 *          embedded batch, through the emit channel.
 *
 * ── Why a chart and not a loop ──────────────────────────────────────────────
 * Indexing is where a corpus acquires the properties retrieval later depends
 * on, and every one of those is a question someone eventually asks at an
 * awkward moment: *why is this chunk in the index? why was that one skipped?
 * what did this run cost? which document went missing?* A `for` loop answers
 * none of them after it has finished. A chart answers all of them from its own
 * commit log, months later, without the caller having saved anything.
 *
 *   discover → load → split → plan (DECIDER)
 *            → take-window → embed (FAN-OUT + retry) → tally → more? ⟲
 *            → remove → report
 *
 * The **plan** stage is a real decider rather than an `if`, because "skip this
 * chunk" is a decision with evidence: the stored content hash equals the new
 * one AND the stored embedder fingerprint equals the current one. Both
 * predicates read from scope, so `decide()` captures the values that drove the
 * choice and `FlowRecorder.onDecision` carries them — which is what makes
 * "why was that one skipped?" answerable rather than merely plausible.
 *
 * The **embed** stage fans out with `addParallelForEach`, one branch per batch,
 * each with a declarative `retry`. A hand-rolled retry inside the stage would
 * be invisible: the narrative would show one stage and the two rate-limited
 * attempts before the successful one would leave no mark. Declared, every
 * attempt is in the record.
 *
 * It fans out over a WINDOW rather than over every batch, and loops. That is
 * not an optimisation: `maxBranches` truncates the extra items rather than
 * queueing them, so a single fan-out over 200 batches with a ceiling of 4
 * would embed 4 and report success. The window can never exceed the ceiling,
 * and the loop comes back for the rest.
 *
 * ── Pausing, and the honest limit on it ─────────────────────────────────────
 * A large corpus can exceed a budget mid-run, so the window loop is where a
 * long run can stop. **It can only stop at a WINDOW BOUNDARY**, and that is a
 * real constraint rather than a preference: `interrupt()` re-runs its stage
 * from the top on resume, so a pause inside an embedder call would re-embed
 * everything that call had already done. Every completed batch is committed
 * before the loop comes round, so a resume re-embeds at most the window that
 * was in flight.
 */
import type { Embedder } from '../memory/embedding/index.js';
import type { MemoryStore } from '../memory/store/index.js';
import type { MemoryIdentity } from '../memory/identity/index.js';
import { compile } from './indexCorpus/chart.js';
import type { DocumentLoader, DocumentSource, IndexReport, Splitter } from './types.js';

export interface IndexCorpusConfig {
  /** Where the documents come from. */
  readonly source: DocumentSource;
  /** Where the vectors go. Any `MemoryStore`; `sqliteVectorStore` to keep them. */
  readonly store: MemoryStore;
  /** What turns chunk text into vectors. */
  readonly embedder: Embedder;
  /**
   * The namespace to index into. Defaults to the same
   * `{ conversationId: '_global' }` that `defineRAG` reads from, so index with
   * no options and retrieve with no options and the two meet.
   */
  readonly corpus?: MemoryIdentity;
  /**
   * How to cut the documents. Default `byHeading()` — the one strategy that
   * reads the document's own structure instead of inferring it.
   */
  readonly splitter?: Splitter;
  /** Loaders consulted before the built-ins. */
  readonly loaders?: readonly DocumentLoader[];
  /**
   * The embedder's id, stored per vector and refused on when it changes.
   * Defaults to `embedder.id`.
   */
  readonly embedderId?: string;
  /** Chunks per embed batch. Default 64. */
  readonly batchSize?: number;
  /**
   * How many batches embed at once. Default 4.
   *
   * A hard ceiling on PARALLELISM, not on total work: batches beyond it wait
   * for the next window rather than being dropped.
   */
  readonly maxConcurrentBatches?: number;
  /** Attempts per batch, including the first. Default 3. */
  readonly attempts?: number;
  /**
   * Delete chunks whose document is no longer in the source. Default true —
   * an index that answers from a document you deleted is worse than one that
   * does not answer.
   */
  readonly removeMissing?: boolean;
  /**
   * The embedder's input ceiling in characters. Chunks longer than this are
   * embedded anyway (the embedder clips them) and RECORDED in
   * `report.truncated` / `report.truncatedCount` — so silent half-embedding
   * becomes a number you can see, and a run that clipped anything says so once
   * on `console.warn`.
   *
   * **Default (9.1.0): the embedder's own declared `maxInputChars`**, falling
   * back to 2,000 — the measured `localEmbedder` cliff — for an embedder that
   * declares none. Passing a number here always wins over both: you are
   * allowed to know your corpus is denser than the embedder's own arithmetic
   * assumes.
   *
   * Before 9.1.0 this defaulted to 2,000 for EVERY embedder, which is the
   * on-device cliff applied to hosted models that read sixteen times as much.
   * Combined with a splitter told to cut larger chunks — `byHeading({ maxChars:
   * 2500 })` — the result was a corpus indexed by the OPENING of each chunk
   * while the whole chunk was served as the passage, so retrieval could not
   * find wording plainly visible in the block the model was shown.
   */
  readonly maxChunkChars?: number;
}

/**
 * Build and run the indexing chart.
 *
 * @returns the report — which is also committed to the run's own log, so it is
 *   evidence rather than only a return value.
 *
 * @example
 * ```ts
 * const report = await indexCorpus({
 *   source: { dir: './docs' },
 *   store: sqliteVectorStore({ file: './corpus.db' }),
 *   embedder: staticEmbedder(),
 * });
 * // { discovered: 3, loaded: 3, chunks: 14, embedded: 14, skipped: 0, removed: 0, … }
 * ```
 */
export async function indexCorpus(config: IndexCorpusConfig): Promise<IndexReport> {
  const chart = buildIndexChart(config);
  // `run()` hands back `{ state, output, executionTree, commitLog }`. The
  // report is read off the final state — and it is ALSO in `commitLog`, which
  // is the copy that survives without the caller keeping this return value.
  const result = (await chart.run({})) as { state?: { report?: IndexReport } };
  const report = result?.state?.report;
  if (!report) {
    throw new Error('indexCorpus: the chart finished without producing a report.');
  }
  return report;
}

/**
 * The chart itself, exposed so a caller can mount it, attach recorders to it,
 * or run it under their own executor — the same freedom every other chart in
 * this library gives.
 */
export function buildIndexChart(config: IndexCorpusConfig): ReturnType<typeof compile> {
  return compile(config);
}
