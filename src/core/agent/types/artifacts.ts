import type { RecordedCauseInput } from '../../../recorders/observability/indexedCause/filing.js';
import type { ArtifactStore } from '../../../artifacts/types.js';
import type { ArtifactPlacement } from '../../../artifacts/placement.js';
import type { TrustBoundaryRecorder } from '../../../trust-boundaries/types.js';

/**
 * The object form of `AgentOptions.artifacts` (9.22.0): the store plus its
 * operator dials. `placement` cannot be spelled without `store` — a
 * threshold with nowhere to put what it catches would be configuration that
 * lies, and the shape refuses it before a runtime check has to.
 */
export interface AgentArtifactsOptions {
  /** Observe a pointer before wants dispatch or recommendation in a refusal. */
  readonly pointerLiveness?: import('../../../artifacts/pointers.js').PointerLiveness;
  /** The claim-check store — same seam as the bare `ArtifactStore` form. */
  readonly store: ArtifactStore;
  /**
   * The placement threshold. A tool result whose finalized text exceeds
   * `maxInlineChars` is checked into the store (under the tool's declared
   * `resultKind`, or `tool-result/<toolName>` when it declares none) and the
   * model reads the claim ticket instead.
   * Judged AFTER the tool's own `resultCeiling` (the author's refusal comes
   * first) and BEFORE the agent-level `maxToolResultChars` truncation net
   * (which then measures the ticket, so it should rarely fire). Omitted →
   * results are never measured and never placed, exactly as before.
   */
  readonly placement?: ArtifactPlacement;
  /**
   * Check each completed run's RECORDING into the store (9.26.0), so a screen
   * can replay the turn later without the deployment inventing a place to keep
   * it.
   *
   * `true` for the default naming, or `{ label }` to name them yourself. Off by
   * default: unset, no recorder is attached, no events are captured, and the
   * run is byte-identical to every earlier release.
   *
   * ── What lands, and where ───────────────────────────────────────────────
   * The `recordRun` contract exactly — `{ snapshot, events, structure }`, the
   * three things a viewer needs and the shape `observeRecording()` consumes —
   * minted as kind `'recording/run'` in the RUN's own artifact scope, with
   * `origin.runId` joining it back to the trace. The existing wire ops serve
   * it: `{ op: 'artifact-get', ref }` returns the recording, and no new
   * operation was needed for any of it. Retention rides the store, so
   * recordings age out under the same ttl and byte budget everything else
   * does.
   *
   * ── The cost, stated rather than discovered ─────────────────────────────
   * Recording a run means an event tail and a boundary recorder for its
   * duration, and the mint is one store write on the way OUT of `run()` — the
   * answer is fully composed before the write begins and the write can never
   * change it, but `run()` does return after it rather than before. That is
   * deliberate: a fire-and-forget write is a recording lost whenever the
   * container exits with the reply, which is exactly the deployment that wants
   * this most.
   *
   * A mint that FAILS degrades to the old behaviour — the answer is returned
   * unchanged, and the failure lands on the record as
   * `agentfootprint.artifacts.refused`. A run never fails because its
   * recording could not be filed.
   *
   * Nothing is minted for a run that paused (there is no completed run yet) or
   * threw. A resumed run mints when it completes, and its recording covers the
   * RESUMED run — which is what the recorder saw.
   */
  readonly recordings?: boolean | AgentRecordingsOptions;
  /**
   * Offer the built-in `present` tool when this store is attached. Defaults
   * to true. Set false to keep the host's tool menu while retaining artifact
   * access, placement and recording. The static tool name stays reserved.
   */
  readonly autoPresent?: boolean;
}

/** The object form of {@link AgentArtifactsOptions.recordings}. */
export interface AgentRecordingsOptions {
  /**
   * The label every minted recording carries, verbatim.
   *
   * Absent, each is labelled `run <runId>`. A static label repeats across runs
   * on purpose — what distinguishes two recordings is the ref and
   * `origin.runId`, and a library that decorated your label to make it unique
   * would be overruling the name you chose.
   */
  readonly label?: string;
  /**
   * Mint the recording PACKED: every value it holds in more than one place is
   * written once (`packRecording`, format `agentfootprint.recording.packed.v1`).
   * Default `false` — the plain `{ snapshot, events, structure }` text.
   *
   * A plain recording repeats the conversation once per place that saw it, so
   * it grows with the square of the iteration count; measured with 1,000-row
   * tool results, 808 MB at 40 iterations, and past JSON's string limit before
   * 80. Packed, the same runs are a few MB and grow linearly. A reader expands
   * it with `unpackRecording` (from `agentfootprint/observe`), which also reads
   * a plain recording unchanged — adopt the reader first, then pack.
   */
  readonly packed?: boolean;
  /**
   * Capture explanation facts incrementally for eligible runs. Parts layout
   * only. Uses a v3 index and requires a store that retains SHA-256 digests.
   * Default false. Unsupported captures use the ordinary whole read.
   */
  readonly accountEvidence?: boolean;
  /**
   * Host hook after a complete parts filing. Requires writeProvenance
   * 'reads-prefix' for a usable root. Call indexRecordedCause inside this
   * awaited hook and keep the resulting receipt with the authorized recording.
   * Ineligible records (including redaction, dropped events or missing
   * digest) skip this hook. Its failure never changes the recorded answer.
   */
  readonly onCauseReady?: (input: RecordedCauseInput) => void | Promise<void>;
  /**
   * How the recording is stored. Default `'whole'`: one `recording/run`
   * artifact, exactly as before.
   *
   * `'parts'` stores an index (`recording/run-index`), the base part (the
   * recording without its subflow results) and invocation parts of about 1 MiB
   * (`recording/run-part`), all in the run's scope. A reader then opens the
   * index and reads only the part it needs: `openSavedRecording` (from
   * `agentfootprint/observe`) reads both layouts. With `packed`, each part is
   * packed on its own. Every part is written first and the index last; the
   * receipt names the index. A filing that cannot finish deletes what it wrote,
   * writes no index and lands as `agentfootprint.artifacts.refused`.
   *
   * The cost, stated: N + 2 awaited store writes on the way out of `run()` (N
   * invocation parts, the base part, the index) instead of one, and as many
   * artifacts against the scope's count budget. A small run takes three
   * artifacts instead of one, so a scope that keeps 256 artifacts holds about 85
   * small recordings instead of 256, before anything else it stores.
   *
   * A store that states its budget (`ArtifactStore.scopeBudget`; every in-tree
   * adapter does) lets the writer refuse BEFORE the first put when the parts
   * and the index together exceed the scope's byte or count budget: no put, no
   * sweep. That proves the recording fits an EMPTY scope, as the whole layout's
   * up-front refusal does; filing may still evict older artifacts to make room,
   * as a whole recording does. A store that states no budget keeps the plain
   * behaviour: each put is judged alone, so a recording whose parts each fit but
   * together do not can evict the scope's other artifacts before the writer
   * stops (a 100 KB scope holding a 60 KB dataset, and six 20 KB parts, ends
   * empty).
   *
   * Also stated: two runs filing into one scope at once can evict each other's
   * parts (the reader then reports `part-missing` for exactly those, and the
   * eviction shows on the OTHER run's record as `artifacts.expired`). Filing
   * takes no cancel signal. A process that dies between puts leaves parts with
   * no index: no reader can address them, but they count against the scope
   * until retention removes them.
   */
  readonly layout?: 'whole' | 'parts';
  /**
   * Create a fresh recorder for each invocation, typically with
   * `trustBoundaryRecorder` from `agentfootprint/observe`. Its snapshot contains
   * only the invocation's own typed facts. A resumed run captures its own leg.
   * Omit to leave trust capture off.
   */
  readonly trustBoundaries?: () => TrustBoundaryRecorder;
}
