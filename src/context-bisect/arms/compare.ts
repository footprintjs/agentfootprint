/**
 * `compareStrategyArms` — the substitution counterfactual as ONE call.
 *
 * Take two or more named configurations, run each of them N times
 * through the consumer's factory, and say — honestly — which ones answer
 * differently from the incumbent. The product loop over `probe.ts` +
 * `verdict.ts`, the way `rerunWithoutSources` is the product loop over the
 * ablation machinery.
 *
 * ## The order of operations, and why it is this order
 *
 * 1. VALIDATE first (`validate.ts`): every refusal that can be known from the
 *    declaration fires before a single model call.
 * 2. RUN the baseline arm. Its answers are needed before the reference can be
 *    chosen, because a caller with no prior run gets the baseline arm's own
 *    first answer as the reference.
 * 3. SCORE the baseline against the reference. This one probe does three jobs
 *    at once and pays for none of them twice: the STABILITY gate (zero flips),
 *    the NULL BAND (its similarity spread), and the baseline's own row in the
 *    readout.
 * 4. RUN + SCORE each challenger, check its manifest, issue its verdict.
 *
 * Cost is exactly `samples × arms` runner calls, reported as `runsUsed`. There
 * is no hidden extra probe: the incumbent is one of the arms, not a surcharge.
 */

import { assessBaseline } from '../baseline.js';
import { openRunBudget, planAblationRuns } from '../runBudget.js';
import { defaultOutcomeComparator, referenceMiss, resolveSamples } from '../ablation.js';
import { CONTEXT_BISECT_DEFAULTS } from '../types.js';
import type { AblationRunStats, OutcomeComparator } from '../types.js';
import { checkArmApplied } from './manifest.js';
import { measureArm, nullBandFrom, scoreArmRuns, prepareArm } from './probe.js';
import { requestOrderCheck } from './requestOrder.js';
import type {
  ArmOutcome,
  ArmRunner,
  CompareStrategyArmsOptions,
  StrategyComparison,
} from './types.js';
import { verdictForArm } from './verdict.js';

export async function compareStrategyArms(
  options: CompareStrategyArmsOptions,
): Promise<StrategyComparison> {
  const samples = resolveSamples(options.samples);
  const plan = Array.from(options.arms, prepareArm);
  const declared = plan.map(({ arm }) => arm);
  const { runner: invoke, originalAnswer, embedder, answerChanged } = options;
  const runner: ArmRunner = (arm, run) => Reflect.apply(invoke, options, [arm, run]);
  const baselineArmId = options.baselineArmId ?? declared[0]?.id;
  const gate = openRunBudget(
    options,
    planAblationRuns({ kind: 'arms', arms: declared, baselineArmId, samples }),
  );
  const flipThreshold = options.flipThreshold ?? CONTEXT_BISECT_DEFAULTS.flipThreshold;
  // The band gates the verdict ONLY when the flip comparator IS the similarity
  // comparator — the one instrument, two readouts rule (see NullBand).
  const usesDefaultComparator = answerChanged === undefined;
  const outcomeChanged: OutcomeComparator =
    answerChanged ?? defaultOutcomeComparator(embedder, flipThreshold);

  const baseline = plan.find((entry) => entry.arm.id === baselineArmId);
  if (!baseline) throw new Error('Missing baseline arm.');
  const order =
    baseline.arm.systemOrder === undefined ? undefined : requestOrderCheck(baselineArmId, runner);
  const baselineRuns = await measureArm(baseline, runner, samples, gate, order);

  // The reference: the run that actually happened, or — for a fresh A/B with no
  // prior answer — the incumbent's own first answer. Repetition 0 then compares with
  // itself, which is why `reference.from` is reported: stability rests on the
  // remaining N−1 runs, and a reader must be able to see that.
  const referenceFrom = originalAnswer !== undefined ? 'prior-run' : 'baseline-arm';
  const reference = originalAnswer ?? baselineRuns.answers[0] ?? '';

  const baselineStats = assessBaseline(
    await scoreArmRuns(baselineRuns, reference, embedder, outcomeChanged),
    referenceFrom,
  );
  gate.check();
  // ZERO TOLERANCE, the same gate bisect.ts and localize.ts apply: one
  // un-intervened flip marks the scenario unstable. The majority rule would let
  // a 1-in-3 flaky scenario through to a causal verdict.
  const baselineStable = baselineStats.baselineCheck.stable;
  const band = nullBandFrom(baselineArmId, baselineStats, usesDefaultComparator);

  const arms: ArmOutcome[] = [];
  for (const entry of plan) {
    const { arm } = entry;
    const isBaseline = arm.id === baselineArmId;
    const runs = isBaseline ? baselineRuns : await measureArm(entry, runner, samples, gate, order);
    const stats: AblationRunStats = isBaseline
      ? baselineStats
      : await scoreArmRuns(runs, reference, embedder, outcomeChanged);
    gate.check();
    // An arm cannot be outside its own band; saying otherwise would put the
    // incumbent in the readout as a finding about itself.
    const outsideNullBand = !isBaseline && stats.similarity.mean < band.floor;
    const { application } = runs;
    // Different labels or unequal sets of declarations can still describe one configuration.
    const overlapping =
      order === undefined &&
      !isBaseline &&
      application.applied &&
      baselineRuns.application.applied &&
      baselineRuns.manifests.some((m) => checkArmApplied(arm, m).length === 0) &&
      runs.manifests.some((m) => checkArmApplied(baseline.arm, m).length === 0);
    arms.push({
      armId: arm.id,
      isBaseline,
      runs: stats,
      answers: runs.answers,
      outsideNullBand,
      application,
      ...(isBaseline
        ? {}
        : {
            verdict: verdictForArm(arm.id, stats, {
              baselineArmId,
              baselineStable,
              baselineStats,
              overlapping,
              baselineApplication: baselineRuns.application,
              band,
              outsideNullBand,
              application,
            }),
          }),
    });
  }

  return {
    reference: { from: referenceFrom, text: reference },
    baselineArmId,
    baselineStable,
    nullBand: band,
    arms,
    runsUsed: samples * plan.length,
    summary: summarize(arms, baselineArmId, baselineStats),
  };
}

/** Plain-language recap — PRESENTATION ONLY; the fields above are the data. */
function summarize(
  arms: readonly ArmOutcome[],
  baselineArmId: string,
  baselineStats: ReturnType<typeof assessBaseline>,
): string {
  const challengers = arms.filter((arm) => !arm.isBaseline);
  const runs = `${arms.length} arms × ${baselineStats.samples} runs`;
  if (!baselineStats.baselineCheck.stable) {
    return (
      `The baseline arm '${baselineArmId}' ${referenceMiss(baselineStats)} — ` +
      `no arm comparison is trustworthy on an unstable scenario (${runs} spent; see each arm's ` +
      `verdict).`
    );
  }
  const control = arms.find((arm) => arm.isBaseline);
  if (!control?.application.applied) {
    return `${runs}. Baseline arm '${baselineArmId}' reproduced the answer, but its configuration was unverified. All comparisons are inconclusive.`;
  }
  const named = (kind: string): string =>
    challengers
      .filter((arm) => arm.verdict?.verdict === kind)
      .map((arm) => `'${arm.armId}'`)
      .join(', ') || 'none';
  return `${runs}, baseline arm '${baselineArmId}' reproduced. Answered differently: ${named(
    'confirmed',
  )}. Not distinguishable: ${named('not-confirmed')}. Inconclusive: ${named('inconclusive')}.`;
}
