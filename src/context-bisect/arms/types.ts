/**
 * Strategy arms — the SUBSTITUTION tier of the counterfactual engine.
 *
 * Pattern: sibling spec type, shared statistics.
 * Role:    answer "scorer A versus scorer B", "topK versus a re-ranker",
 *          "sliding-window versus token-budget" with the SAME repeated-run
 *          discipline the ablation tier uses — and without pretending a
 *          substitution is a removal.
 *
 * ## Why this is NOT a fifth arm on `AblationSpec`
 *
 * Ablation is REMOVAL. `AblationSpec` names inputs an agent is BUILT from and
 * `applyAblations` filters them out; the ablated agent is strictly smaller than
 * the original. Substitution is REPLACEMENT: the agent that re-ranks instead of
 * taking top-K is not smaller, it is different. Three concrete costs decided
 * this, and each one is a place a shared union would have produced a
 * confident-looking verdict for an incoherent comparison:
 *
 *  1. **`bisectCulprits` would accept it.** The union feeds a delta-debugging
 *     search (`bisect.ts`) whose premise is that probes are SUBSETS of removals:
 *     it halves the candidate set, probes each half, and returns a "minimal
 *     culprit set". Substitutions do not compose that way — swapping the scorer
 *     and swapping the window at once is a THIRD arm, not a bigger removal — and
 *     the answer it would print ("minimal culprit set = {scorer swap}") is the
 *     wrong tier of claim entirely: an arm is an alternative configuration, not
 *     a culprit. A type that lets an incoherent comparison reach a verdict is
 *     worse than the limitation it removes.
 *  2. **`rerunWithoutSources` would report it under `removed`.** Its result
 *     type, its `removableSources` vocabulary and every sentence it composes say
 *     "removing X". A substitution arriving through its `ignore` escape hatch
 *     would be described, in a field NAME, as something it is not.
 *  3. **`applyAblations` has nowhere to put it.** It returns filtered
 *     `{tools, injections, memoryEntries}`. A substitution is not a filter of
 *     those inputs; it is a construction choice made before they exist.
 *
 * The rejected third option — a `'strategy'` arm that genuinely ABLATES, i.e.
 * falls back to the library default — was rejected because "no retrieval at
 * all" and "re-rank instead of top-K" are different experiments and only the
 * second is what a researcher means. The manifest already treats `memories: []`
 * as an arm of its own; an arm that silently meant "the default" would answer a
 * question nobody asked while looking like it supported the one they did.
 *
 * So: sibling TYPE, shared STATISTICS. `AblationRunStats`, `SimilarityStats`,
 * `resolveSamples`, `similarityStats`, `costStatsFrom`, `probeFlipped` and
 * `defaultOutcomeComparator` are reused. The four existing spec arms remain
 * distinct from substitutions (see test/context-bisect/ablation-union-pinned).
 *
 * ## What the library can and cannot DO with an arm
 *
 * For a removal the library can perform the intervention: `applyAblations`
 * filters the inputs. For a substitution it cannot — construction is the
 * consumer's code, and no library can reach into it and replace a scorer. What
 * it can do instead is DECLARE the arm and then VERIFY it took effect, because
 * 9.41.0 made configuration self-describing: `agentfootprint.agent.run_configured`
 * names the provider, model, react mode, window, each memory's strategy /
 * retrieval / embedder, the graph's posture and classifier, and the evidence
 * posture. {@link ArmFacets} is deliberately that same vocabulary, so a run's
 * own manifest — not the experimenter's bookkeeping — says which arm it belonged
 * to. A contradiction makes the comparison inconclusive.
 *
 * An arm may ALSO carry `ablations`: removals ride inside an arm through the
 * unchanged removal machinery (`applyArm` → `applyAblations`). Composition, not
 * union — each type still means exactly one thing.
 */

import type { AblationRunBudget } from '../runBudget.js';
import type { RunManifestLike } from '../../recorders/observability/recordedManifest.js';
import type { Embedder } from '../../influence-core/index.js';
import type {
  AblationRunStats,
  AblationSpec,
  AblationVerdict,
  OutcomeComparator,
  RunCost,
  SimilarityStats,
} from '../types.js';

// The manifest an arm is checked against (`RunManifestLike`, `ManifestMemoryLike`)
// is the recording's own vocabulary: `recorders/observability/recordedManifest.ts`.

// ─── The arm ─────────────────────────────────────────────────────────

/** The memory facet of an arm — matched against the manifest's memory rows. */
export interface ArmMemoryFacet {
  /** Narrow the match to ONE mounted memory by `defineMemory({ id })`. Without
   *  it, ANY mounted memory satisfying the other fields counts as a match. */
  readonly id?: string;
  readonly type?: string;
  /** The compiled strategy KIND (`'window'`, `'topK'`, …). */
  readonly strategy?: string;
  /** `RetrievalStrategy.name` — the spelled-out retrieval rule. This is the
   *  field a "topK versus re-rank" study varies. */
  readonly retrieval?: string;
  readonly embedderId?: string;
  readonly flavor?: string;
}

/**
 * What ONE arm holds constant, in the vocabulary the run manifest speaks.
 *
 * Every field here has a counterpart in `AgentRunConfiguredPayload`, and that
 * is the whole point: a facet a consumer declares is a facet the engine can
 * CHECK against the run that actually happened. Request-order arms declare
 * `StrategyArm.systemOrder` separately and verify it against each replay.
 */
export interface ArmFacets {
  /** `LLMProvider.name` of the effective provider. */
  readonly provider?: string;
  readonly model?: string;
  readonly reactMode?: 'classic' | 'dynamic' | 'dynamic-grouped' | 'dynamic-whole-pass';
  /** `WindowStrategy.name` — the "sliding-window versus token-budget" axis. */
  readonly window?: string;
  /** `IntentScorer.name` — the "scorer A versus scorer B" axis. */
  readonly scorer?: string;
  readonly routing?: 'assist' | 'guard' | 'rails';
  readonly continuity?: 'turn' | 'conversation';
  readonly evidenceGate?: 'assist' | 'guard' | 'rails';
  readonly memory?: ArmMemoryFacet;
}

/**
 * One configuration under test.
 *
 * For a configuration comparison, a challenger declares `facets` to check
 * against the manifest or `ablations` to apply with `applyArm`, or both.
 * The baseline may omit both. A manifest alone cannot verify a removal.
 *
 * For captured request replay, every arm including the baseline must give
 * its complete `systemOrder`. Order alone can distinguish two arms.
 * The baseline must replay the unchanged capture on every repetition.
 */
export interface StrategyArm {
  /** Stable label. Appears in every verdict sentence and keys the readout. */
  readonly id: string;
  readonly facets?: ArmFacets;
  /** Exact ordered occurrence names checked on each captured request replay. */
  readonly systemOrder?: readonly string[];
  /** Named system piece removal on the same captured request. Requires systemOrder. */
  readonly systemPieceRemoval?: import('../requestReplay.js').SystemPieceRemoval;
  /** Removals this arm also applies — the four `AblationSpec` kinds, unchanged. */
  readonly ablations?: readonly AblationSpec[];
}

// ─── The runner ──────────────────────────────────────────────────────

/**
 * What one run of one arm reported back.
 *
 * `manifest` is the connection to 9.41.0: capture it with
 * `agent.on('agentfootprint.agent.run_configured', e => …)` inside the runner
 * (or hand the run's captured events to `manifestFromEvents`). Return one
 * manifest per repetition so each declaration can be checked.
 */
export interface ArmRunResult {
  readonly output: string;
  readonly cost?: RunCost;
  readonly manifest?: RunManifestLike;
}

/**
 * Run one repetition of the same scenario under a declared arm.
 *
 * - For ordinary configurations, build a fresh agent and provider per call.
 *   Apply `arm.ablations` with `applyArm` at construction. Return the run's
 *   manifest for each repetition so the declared facets can be checked.
 * - For ordered comparisons, reuse one captured request and its adapter.
 *   Forward the repetition object unchanged to the replay runner. Return
 *   that call's fresh result even when no configuration facets are declared.
 * - Use `arm.id` for lookup. Ordered and budgeted comparisons pass a frozen copy.
 * - `run.rep` indexes repetitions within each arm. The legacy `run.seed`
 *   is the same index. Equal indices across arms do not imply matched draws.
 * - A bare string preserves the answer and supplies no verification evidence.
 */
export type ArmRunner = (
  arm: StrategyArm,
  run: { readonly rep?: number; readonly seed: number },
) => Promise<string | ArmRunResult>;

// ─── Arm application (the manifest check) ────────────────────────────

/** One declared facet the run manifest contradicted. */
export interface ArmFacetMismatch {
  /** Dotted facet path — `'model'`, `'memory.retrieval'`, `'skillGraph.scorer'`. */
  readonly facet: string;
  readonly declared: string;
  /** What the manifest said. ABSENT means the manifest did not declare that
   *  field at all — which, per the manifest's own rule, means "not configured"
   *  and is therefore still a contradiction of a declared arm. */
  readonly observed?: string;
}

/** Did the arm the consumer DECLARED match the runs that actually happened? */
export interface ArmApplication {
  /** The declaration this evidence was checked against. */
  readonly armId?: string;
  /** Application evidence for the whole arm, including any requested removals. */
  readonly evidence?: 'verified' | 'partial' | 'absent' | 'contradicted' | 'unverifiable';
  /** One entry per repetition in runner order, including missing configuration or request evidence. */
  readonly repetitions?: readonly ('matched' | 'absent' | 'contradicted' | 'unverifiable')[];
  /** How many of this arm's runs reported a manifest. */
  readonly manifestsSeen: number;
  /** Every repetition supplied the evidence required for its declared facets and request order. */
  readonly checked: boolean;
  /** Every repetition verified all declared interventions. */
  readonly applied: boolean;
  readonly mismatches: readonly ArmFacetMismatch[];
}

// ─── The null band (what "placebo" means for a substitution) ─────────

/**
 * The inert-intervention control for an arm comparison.
 *
 * The cost tier's leave-one-out placebo does NOT transfer: it works by holding
 * out one member of a POPULATION of peer suspects, and a comparison of two arms
 * has no such population — leaving an arm out leaves an experiment, not a
 * control. What does transfer is the placebo IDEA, in a stronger form: the
 * inert intervention is RE-RUNNING THE SAME CONFIGURATION, and the engine
 * already pays for it (the baseline arm's own runs). Its similarity
 * spread against the reference is the null distribution a challenger must fall
 * outside of; `floor` is the strictest point of it.
 *
 * Two axes, two controls, and they are not interchangeable:
 *  - the COMPARATOR axis's control is the baseline arm's own flip count, which
 *    must be ZERO (the stability gate — same zero-tolerance rule `bisect.ts`
 *    and `localize.ts` use);
 *  - the SIMILARITY axis's control is this band.
 * The band only participates in a verdict when the flip comparator IS the
 * similarity comparator (`gates`). With a domain comparator the two axes are
 * different instruments, and vetoing a genuine decision flip with an embedding
 * statistic would suppress a true finding — so it is reported and not applied.
 */
export interface NullBand {
  readonly baselineArmId: string;
  /** The baseline arm's own similarity to the reference across its runs. */
  readonly similarity: SimilarityStats;
  /** The floor a challenger's mean similarity must fall BELOW to be
   *  distinguishable from run-to-run noise (`similarity.min`). */
  readonly floor: number;
  /** Zero observed similarity spread. This cannot establish exact answer equality
   * or deterministic provider behavior. */
  readonly degenerate: boolean;
  /** The band participated in the verdicts (default comparator only). */
  readonly gates: boolean;
  /** Plain-language recap. PRESENTATION ONLY — read the fields as data. */
  readonly note: string;
}

// ─── The readout ─────────────────────────────────────────────────────

/** One arm's evidence. */
export interface ArmOutcome {
  readonly armId: string;
  readonly isBaseline: boolean;
  /** The same per-probe statistics the ablation tier reports (samples, flips,
   *  similarity mean/min/max/stdev, and `cost` when the runner reported one). */
  readonly runs: AblationRunStats;
  /** Every answer, in repetition order. */
  readonly answers: readonly string[];
  /** Mean similarity to the reference fell below the null band's floor. Always
   *  false for the baseline arm — an arm cannot be outside its own band. */
  readonly outsideNullBand: boolean;
  readonly application: ArmApplication;
  /**
   * The CAUSAL-tier claim for this arm versus the baseline arm. Absent on the
   * baseline arm itself (it is the reference, not a challenger).
   */
  readonly verdict?: AblationVerdict;
}

/** The finished comparison. */
export interface StrategyComparison {
  /**
   * The answer every arm's similarity and flip count was measured against.
   * `'prior-run'` — the caller's `originalAnswer`, i.e. the run that actually
   * happened. `'baseline-arm'` — no prior answer was supplied, so the baseline
   * arm's first answer became the reference; that run then contributes a
   * trivially identical comparison and stability rests on the remaining N−1.
   */
  readonly reference: { readonly from: 'prior-run' | 'baseline-arm'; readonly text: string };
  readonly baselineArmId: string;
  /** The baseline arm reproduced the reference on EVERY run. False ⇒ every
   *  verdict is `'inconclusive'`; nothing is trustworthy on an unstable
   *  scenario. */
  readonly baselineStable: boolean;
  readonly nullBand: NullBand;
  /** One row per arm, declaration order, baseline included. */
  readonly arms: readonly ArmOutcome[];
  /** Consumer-runner invocations spent (`samples × arms`). */
  readonly runsUsed: number;
  /** Plain-language recap. PRESENTATION ONLY — read the fields as data. */
  readonly summary: string;
}

export interface CompareStrategyArmsOptions extends AblationRunBudget {
  /** At least two, distinct, each non-baseline arm declaring something. */
  readonly arms: readonly StrategyArm[];
  readonly runner: ArmRunner;
  /** Embedder for the similarity readout, the null band and the default
   *  comparator. `mockEmbedder()` is fine offline. */
  readonly embedder: Embedder;
  /** Which arm is the incumbent. Default: the first arm. */
  readonly baselineArmId?: string;
  /** The answer the run that actually happened produced. Omit for a fresh A/B
   *  — the baseline arm's first answer becomes the reference. */
  readonly originalAnswer?: string;
  /** Runs PER ARM. Default 3; clamped to ≥ 2 (never single-run claims). */
  readonly samples?: number;
  /** Did the answer CHANGE? Default: embedding similarity < `flipThreshold`.
   *  Passing one turns the null band OFF as a gate (see {@link NullBand}). */
  readonly answerChanged?: OutcomeComparator;
  /** Similarity floor for the DEFAULT comparator. Default 0.8. */
  readonly flipThreshold?: number;
}
