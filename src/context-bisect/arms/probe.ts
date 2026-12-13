/**
 * The arm probe — runs in, shared statistics out.
 *
 * Split in two on purpose. `collectArmRuns` only RUNS (it cannot know the
 * reference yet: when no prior answer was supplied, the reference IS the
 * baseline arm's first answer). `scoreArmRuns` only SCORES. Keeping them apart
 * is what lets the reference be chosen between the two halves without a second
 * pass over the model — the same "one ablation, two readouts" thrift
 * `runAblationProbe` applies to cost.
 *
 * Everything statistical is borrowed, not re-derived: `similarityStats`,
 * `costStatsFrom` and `resolveSamples` come from `ablation.ts` unchanged, so an
 * arm's `AblationRunStats` is the same number computed the same way as an
 * ablation's — which is the point of sharing the statistics while keeping the
 * spec types apart.
 */

import {
  openRunBudget,
  planAblationRuns,
  fixedTarget,
  type AblationRunBudget,
  type RunGate,
} from '../runBudget.js';
import { cosineSimilarity } from '../../lib/cosine.js';
import { costStatsFrom, similarityStats } from '../ablation.js';
import type { RunManifestLike } from '../../recorders/observability/recordedManifest.js';
import type { AblationRunStats, Embedder, OutcomeComparator } from '../types.js';
import type {
  ArmApplication,
  ArmFacetMismatch,
  ArmRunner,
  NullBand,
  StrategyArm,
} from './types.js';
import { armConfigKey } from './validate.js';
import { checkArmApplied } from './manifest.js';
import { declaredFacetCount } from './facets.js';
import type { RequestOrderCheck, OrderRepetition } from './requestOrder.js';

/** The raw harvest of one arm's runs — no scoring yet. */
export interface ArmRuns {
  readonly answers: readonly string[];
  readonly loops: readonly number[];
  readonly tokens: readonly number[];
  readonly manifests: readonly RunManifestLike[];
}

/**
 * Call the consumer's runner once per repetition (0..samples-1) for ONE arm and
 * normalize the two return shapes (`string` | `{output, cost?, manifest?}`) —
 * the same normalization `runAblationProbe` performs, so a bare-string runner
 * costs the caller nothing in ceremony.
 */
export async function collectArmRuns(
  arm: StrategyArm,
  runner: ArmRunner,
  samples: number,
  budget: AblationRunBudget = {},
): Promise<ArmRuns & { readonly application: ArmApplication }> {
  const gate = openRunBudget(budget, planAblationRuns({ kind: 'collection', samples }));
  return measureArm(prepareArm(arm), runner, samples, gate);
}

export async function measureArm(
  { arm, original }: ReturnType<typeof prepareArm>,
  runner: ArmRunner,
  samples: number,
  gate: RunGate,
  order?: RequestOrderCheck,
): Promise<ArmRuns & { readonly application: ArmApplication }> {
  // A policy always sees exactly what will run. Existing unguarded factories
  // can still use a Map keyed by the original arm object.
  const target = gate.guarded || order !== undefined ? arm : original;
  const expected = target === original ? armConfigKey(arm) : undefined;
  const invoke = order?.run ?? runner;
  const changed = () =>
    expected !== undefined && (target.id !== arm.id || armConfigKey(target) !== expected);
  const answers: string[] = [];
  const loops: number[] = [];
  const tokens: number[] = [];
  const manifests: RunManifestLike[] = [];
  const slots: (RunManifestLike | undefined)[] = [];
  for (let rep = 0; rep < samples; rep++) {
    const drifted = changed();
    const raw = await gate({ kind: 'arm', arm }, rep, () => invoke(target, { rep, seed: rep }));
    const reported = typeof raw === 'string' ? undefined : raw.manifest;
    // A runner may reuse a mutable event object on its next call.
    const manifest = reported == null ? undefined : snapshotManifest(reported);
    // A mismatch already prevents a claim. A stale matching manifest cannot
    // turn a changed declaration into evidence that the original arm ran.
    if ((drifted || changed()) && (!manifest || !checkArmApplied(arm, manifest).length)) {
      throw new Error('Strategy arm changed during collection.');
    }
    slots.push(manifest);
    if (manifest) manifests.push(manifest);
    if (typeof raw === 'string') {
      answers.push(raw);
      continue;
    }
    answers.push(raw.output);
    if (raw.cost?.loops !== undefined) loops.push(raw.cost.loops);
    if (raw.cost?.tokens !== undefined) tokens.push(raw.cost.tokens);
  }
  gate.check();
  return {
    answers,
    loops,
    tokens,
    manifests,
    application: assessArmApplication(arm, slots, order?.repetitions(arm.id, samples)),
  };
}

/**
 * Score one arm's harvested answers against the reference: similarity per repetition
 * (mean/min/max/stdev) plus the outcome-flip count. Shape-identical to what an
 * ablation probe reports.
 */
export async function scoreArmRuns(
  runs: ArmRuns,
  reference: string,
  embedder: Embedder,
  outcomeChanged: OutcomeComparator,
): Promise<AblationRunStats> {
  const referenceVec = await embedder.embed({ text: reference });
  const similarities: number[] = [];
  let flips = 0;
  for (const answer of runs.answers) {
    const vec = await embedder.embed({ text: answer });
    similarities.push(cosineSimilarity(referenceVec, vec));
    if (await outcomeChanged(reference, answer)) flips++;
  }
  const cost = costStatsFrom(runs.answers.length, runs.loops, runs.tokens);
  return {
    samples: runs.answers.length,
    flips,
    similarity: similarityStats(similarities),
    ...(cost !== undefined ? { cost } : {}),
  };
}

/**
 * Build the inert-intervention control from the baseline arm's OWN runs.
 * See {@link NullBand} for why leave-one-out does not transfer and this does.
 */
export function nullBandFrom(
  baselineArmId: string,
  baselineStats: AblationRunStats,
  gates: boolean,
): NullBand {
  const similarity = baselineStats.similarity;
  const degenerate = similarity.stdev === 0;
  const note = !gates
    ? `Reported, not applied: a custom answerChanged comparator decides the flips, so an ` +
      `embedding-similarity band is a different instrument and must not veto its findings. The ` +
      `control on that axis is the baseline arm's own flip count, which must be zero.`
    : degenerate
    ? `The baseline arm '${baselineArmId}' had zero similarity spread in these runs. ` +
      `The observed floor is ${similarity.min.toFixed(
        3,
      )}. Check the baseline flip count separately. Future runs may vary.`
    : `A challenger must sit further from the reference than the baseline arm '${baselineArmId}' ` +
      `ever did across its own runs (floor ${similarity.min.toFixed(
        3,
      )}, spread ±${similarity.stdev.toFixed(3)}).`;
  return { baselineArmId, similarity, floor: similarity.min, degenerate, gates, note };
}

// Validate before cloning, since structuredClone drops hidden properties.
export function prepareArm(original: StrategyArm) {
  declaredFacetCount(original.facets);
  return { arm: fixedTarget(original), original };
}

// Copy only the nested fields used by the reader. Other run metadata may not be cloneable.
function snapshotManifest(manifest: RunManifestLike): RunManifestLike {
  return {
    ...manifest,
    ...(manifest.llm && { llm: { ...manifest.llm } }),
    ...(manifest.skillGraph && { skillGraph: { ...manifest.skillGraph } }),
    ...(manifest.memories && { memories: manifest.memories.map((row) => ({ ...row })) }),
  };
}

/** Supply one entry per repetition, including undefined for any missing manifest. */
export function checkArmApplication(
  arm: StrategyArm,
  manifests: readonly (RunManifestLike | undefined)[],
): ArmApplication {
  return assessArmApplication(arm, manifests);
}

function assessArmApplication(
  arm: StrategyArm,
  manifests: readonly (RunManifestLike | undefined)[],
  orders?: readonly OrderRepetition[],
): ArmApplication {
  const declares = declaredFacetCount(arm.facets) > 0;
  const verifiable =
    orders !== undefined ||
    (declares &&
      arm.systemOrder === undefined &&
      arm.systemPieceRemoval === undefined &&
      !arm.ablations?.length);
  const mismatches: ArmFacetMismatch[] = [];
  const seen = new Set<string>();
  let manifestsSeen = 0;
  const repetitions = Array.from(manifests, (manifest, rep) => {
    if (manifest == null) return 'absent' as const;
    manifestsSeen++;
    const differences = checkArmApplied(arm, manifest);
    for (const mismatch of differences) {
      const key = JSON.stringify([mismatch.facet, mismatch.observed]);
      if (seen.has(key)) continue;
      seen.add(key);
      mismatches.push(mismatch);
    }
    const order = orders?.[rep];
    if (order?.mismatch && !seen.has(order.mismatch.facet)) {
      seen.add(order.mismatch.facet);
      mismatches.push(order.mismatch);
    }
    if (differences.length || order?.state === 'contradicted') return 'contradicted' as const;
    if (order?.state === 'absent') return 'absent' as const;
    return verifiable ? ('matched' as const) : ('unverifiable' as const);
  });
  const checked =
    (declares || orders !== undefined) && manifestsSeen > 0 && !repetitions.includes('absent');
  const none =
    orders === undefined ? !manifestsSeen : repetitions.every((state) => state === 'absent');
  const evidence = mismatches.length
    ? 'contradicted'
    : none
    ? 'absent'
    : !verifiable
    ? 'unverifiable'
    : checked
    ? 'verified'
    : 'partial';
  return {
    armId: arm.id,
    manifestsSeen,
    checked,
    applied: evidence === 'verified',
    evidence,
    repetitions,
    mismatches,
  };
}
