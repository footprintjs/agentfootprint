/**
 * MemoryState — shared scope for every stage in a memory pipeline.
 *
 * Each stage reads some fields and writes others; the pipeline's narrative
 * shows who wrote what. Fields are added as layers need them — this is the
 * minimal shape for Layer 2 (load + write stages). Layer 3 will add
 * `candidates`, `selected`, `formatted`; Layer 8 will add summarization
 * fields. Intermediate results are optional so pipelines can mix stages freely.
 *
 * Shape design: fields cluster by pipeline direction.
 *   - `identity` / `turnNumber` / `contextTokensRemaining` are INPUTS
 *     set by the wire layer before the pipeline runs.
 *   - `loaded` is the READ-SIDE output.
 *   - `newMessages` is the WRITE-SIDE input.
 *   - (later layers: `candidates`, `selected`, `formatted`, `saveBatch`)
 */
import type { MemoryIdentity } from '../identity/index.js';
import type { MemoryEntry } from '../entry/index.js';
import type { LLMMessage as Message } from '../../provider-contract/types.js';

export interface MemoryState {
  /**
   * Scoping for every storage call this pipeline makes. Wire layer
   * populates this before the pipeline runs; stages MUST NOT mutate it.
   */
  readonly identity: MemoryIdentity;

  /** Live conversation at read time, including the current question and any tool results. */
  readonly messages: readonly Message[];

  /**
   * WHICH TURN of this conversation this pipeline is running for — 1 for the
   * first exchange, 2 for the second, and so on within one `conversationId`.
   * Set by the wire layer before the pipeline runs.
   *
   * Not a label: write-side stages KEY their entries on it (`msg-{turn}-{i}`,
   * `snap-{turn}`, `beat-{turn}-{i}`) and stamp it into `MemoryEntry.source`
   * so recall can say "remembered from turn 5". Two turns that share this
   * number are one turn overwriting the other.
   *
   * Under an Agent it is resolved once per run against the memory stores
   * themselves (`resolveTurnNumber`), so it survives a fresh Agent — or a
   * fresh process — per turn. A host that mounts these subflows itself owns
   * the number: pass a real one, or call `resolveTurnNumber` to derive it.
   */
  readonly turnNumber: number;

  /**
   * Context-window pressure signal (MemGPT-reviewer ask). Populated by the
   * wire layer with `model.contextWindow - tokensUsedSoFar`. Picker stages
   * (Layer 3) use this to decide how much memory to inject.
   *
   * 0 or negative values should be treated by consumers as "no headroom" —
   * stages typically skip or truncate memory injection in that case.
   */
  readonly contextTokensRemaining: number;

  /**
   * Read-side output: entries loaded from the store this turn. Stages
   * typically APPEND rather than replace so multiple load stages can
   * contribute (e.g. recent-messages + semantic-retrieval + facts).
   */
  loaded: MemoryEntry<Message>[];

  /**
   * Picker output — the subset of `loaded` that fits the context budget,
   * in chronological order (oldest first). Format stages consume this.
   * Empty array when the picker decided NOT to inject memory (budget
   * below minimum, or no entries loaded).
   */
  selected: MemoryEntry<Message>[];

  /**
   * Formatter output — the `Message[]` that will be injected into the
   * LLM's prompt this turn. The wire layer merges this into the agent's
   * messages array (typically as `system` messages before the user turn).
   */
  formatted: Message[];

  /**
   * Retrieval record (8.8.0) — what the search considered, what it
   * admitted, and why about each candidate.
   *
   * Written by `loadRelevant`, refined by `pickByBudget` (budget
   * rejections) and `formatDefault` (the prompt bytes each admitted chunk
   * contributed), and lifted to the PARENT scope by `mountMemoryRead` so
   * it reaches the root commit log — a subflow's own scope never does,
   * which is why a slice could not previously see past the mount.
   *
   * Absent for pipelines that do no retrieval (recency load, fact
   * extraction). Absence means "this pipeline does not rank", never
   * "this pipeline ranked and found nothing".
   */
  retrieved?: import('../retrieval/types.js').RetrievalEvidence;

  /** Current-turn read-side evidence, bounded by the producers. */
  recallOutcomes?: readonly import('../retrieval/outcome.js').MemoryRecallOutcome[];

  /**
   * Write-side input: messages to persist at the end of this turn. The
   * wire layer populates from the agent's final message state;
   * `writeMessages` wraps each as a `MemoryEntry` and calls `store.put`.
   */
  newMessages: Message[];

  /**
   * Write-side input (CAUSAL pipelines): evidence harvested during the run by
   * `causalEvidenceRecorder` — decisions, tool calls, iterations, duration,
   * token usage. Populated by the wire layer via the mount's `evidenceSource`;
   * undefined for non-causal pipelines (observation is unavailable, never measured zero).
   */
  runEvidence?: import('../causal/evidenceRecorder.js').RunEvidence;

  /** Escape hatch for pipeline-specific fields. Typed per-pipeline as needed. */
  [key: string]: unknown;
}
