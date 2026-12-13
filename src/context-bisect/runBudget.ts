import { frozenView, isSealed } from '../lib/frozenCopy.js';
import type { StrategyArm } from './arms/types.js';
import { validateStrategyArms } from './arms/validate.js';
import type { RestorationRerun } from './restoration.js';
import { findDroppedContext, type ContextUnit } from './missingContext.js';
import {
  CONTEXT_BISECT_DEFAULTS as defaults,
  type AblationSpec,
  type AblationRerun,
} from './types.js';

interface Repetitions {
  readonly samples?: number;
}
type Search = Partial<AblationRerun>;

/** A declaration only. Planning never calls the embedder, the hook or a runner. */
export type AblationStudy =
  | ({
      readonly kind: 'arms';
      readonly arms: readonly StrategyArm[];
      readonly baselineArmId?: string;
    } & Repetitions)
  | ({ readonly kind: 'removal'; readonly checkBaseline?: boolean } & Repetitions)
  | ({ readonly kind: 'probe' } & Repetitions)
  | { readonly kind: 'collection'; readonly samples: number }
  | {
      readonly kind: 'bisect';
      readonly rerun: Search;
      readonly maxProbes?: number;
      readonly maxCulprits?: number;
    }
  | {
      readonly kind: 'walk';
      readonly rerun?: Search;
      readonly maxHops?: number;
      readonly maxAblations?: number;
      readonly beamK?: number;
    }
  | {
      readonly kind: 'localize';
      readonly rerun?: Search;
      readonly maxSuspects?: number;
      readonly missingContext?: {
        readonly available: readonly ContextUnit[];
        readonly sent: readonly ContextUnit[];
        readonly rerun?: Partial<RestorationRerun>;
      };
    };

/** Runner invocations on successful completion, before reuse. Provider attempts are unknown. */
export interface AblationRunPlan {
  readonly kind: 'exact' | 'upper-bound';
  readonly runs: number;
}

function limit(name: string, value: number | undefined, fallback: number, min = 1): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < min)
    throw new RangeError(name + ' must be a safe integer >= ' + min);
  return value;
}

/** Retain the two-observation floor when a caller requests one repetition. */
export function resolveSamples(samples?: number): number {
  return Math.max(2, limit('samples', samples, defaults.samples));
}
export function resolvePairSearchTop(rerun: Search): number {
  return limit('pairSearchTop', rerun.pairSearchTop, defaults.pairSearchTop, 0);
}

function localizeBound(input: Extract<AblationStudy, { kind: 'localize' }>): number {
  const { rerun, missingContext: missing } = input;
  const report = limit('maxSuspects', input.maxSuspects, defaults.maxSuspects);
  let runs = 0;
  if (rerun) {
    const singles = limit('rerun.maxSuspects', rerun.maxSuspects, 5);
    // Pair search ranges over the report, even beyond the singles tested.
    const p = Math.min(Math.max(report, singles), resolvePairSearchTop(rerun));
    runs = resolveSamples(rerun.samples) * (1 + singles + (p * (p - 1)) / 2);
  }
  if (missing?.rerun) {
    const samples = resolveSamples(missing.rerun.samples);
    const cap = limit('maxCandidates', missing.rerun.maxCandidates, 5);
    const n = findDroppedContext(missing.available, missing.sent).dropped.length;
    if (n) runs += samples * (1 + Math.min(n, cap));
  }
  return runs;
}

/** Count scheduled repetitions, including baselines. Adaptive searches can finish earlier. */
export function planAblationRuns(input: AblationStudy): AblationRunPlan {
  let kind: AblationRunPlan['kind'] = 'exact';
  let runs: number;
  switch (input.kind) {
    case 'arms':
      validateStrategyArms(input.arms, input.baselineArmId);
      runs = resolveSamples(input.samples) * input.arms.length;
      break;
    case 'removal':
      runs = resolveSamples(input.samples) * (input.checkBaseline === true ? 2 : 1);
      break;
    case 'collection':
      // A raw harvest makes no verdict and keeps its exact requested count.
      runs = limit('samples', input.samples, 0);
      if (!runs) throw new RangeError('collection requires samples');
      break;
    case 'probe':
      runs = resolveSamples(input.samples);
      break;
    case 'bisect':
      kind = 'upper-bound';
      limit('maxCulprits', input.maxCulprits, defaults.maxCulprits);
      resolvePairSearchTop(input.rerun);
      runs =
        resolveSamples(input.rerun.samples) *
        limit('maxProbes', input.maxProbes, defaults.maxProbes);
      break;
    case 'walk': {
      kind = 'upper-bound';
      limit('maxHops', input.maxHops, 8);
      limit('beamK', input.beamK, 2);
      const probes = limit('maxAblations', input.maxAblations, 24);
      runs = input.rerun ? resolveSamples(input.rerun.samples) * probes : 0;
      break;
    }
    case 'localize':
      kind = 'upper-bound';
      runs = localizeBound(input);
      break;
    default:
      throw new TypeError('Unknown ablation study');
  }
  return { kind, runs: limit('planned runs', runs, 0, 0) };
}

type Target =
  | { readonly kind: 'arm'; readonly arm: StrategyArm }
  | { readonly kind: 'ablation'; readonly specs: readonly AblationSpec[] }
  | { readonly kind: 'restoration'; readonly units: readonly ContextUnit[] };

/** Zero-based repetition within this target and prior fresh invocations across this study. */
export type PendingAblationRun = Target & { readonly rep: number; readonly runsUsed: number };

export interface AblationRunBudget {
  /** Cap runner invocations, including the baseline. Zero refuses any study requiring runs. */
  readonly maxRuns?: number;
  /** Supply true to admit this invocation. A refusal stops the study without a verdict. */
  readonly beforeRun?: (next: PendingAblationRun) => boolean | Promise<boolean>;
  /** Stops subsequent entries. To cancel in-flight work pass the signal to the provider too. */
  readonly signal?: AbortSignal;
}

export class AblationRunStopped extends Error {
  constructor(readonly reason: 'limit' | 'refused' | 'aborted', readonly runsUsed: number) {
    super('Ablation stopped (' + reason + ') after ' + runsUsed + ' runner invocations');
    this.name = 'AblationRunStopped';
  }
}

/** One owner per sequential study. Only a fresh runner entry spends a slot. */
export function openRunBudget(options: AblationRunBudget, plan: AblationRunPlan) {
  const { beforeRun, signal, maxRuns } = options;
  const guarded = beforeRun !== undefined || signal !== undefined || maxRuns !== undefined;
  const cap = Math.min(plan.runs, limit('maxRuns', maxRuns, plan.runs, 0));
  let runsUsed = 0;
  const check = () => {
    if (signal?.aborted) throw new AblationRunStopped('aborted', runsUsed);
  };
  check();
  if (plan.runs > cap && (plan.kind === 'exact' || cap === 0))
    throw new AblationRunStopped('limit', 0);
  const enter = async <T>(target: Target, rep: number, invoke: () => Promise<T>): Promise<T> => {
    check();
    if (runsUsed >= cap) throw new AblationRunStopped('limit', runsUsed);
    if (beforeRun !== undefined && (await beforeRun({ ...target, rep, runsUsed })) !== true)
      throw new AblationRunStopped('refused', runsUsed);
    check();
    runsUsed++;
    const result = await invoke();
    check();
    return result;
  };
  return Object.assign(enter, { check, guarded });
}
export type RunGate = ReturnType<typeof openRunBudget>;

/** Snapshot the declared data once, without freezing an object owned by the caller. */
export function fixedTarget<T extends object>(value: T): T {
  const copy = frozenView(value);
  if (!copy || !isSealed(copy)) throw new TypeError('Ablation targets must be plain data');
  return copy;
}

/** Resolve the callable before awaiting any policy or scoring callback. Keep its receiver. */
export function fixedRerun(owner: AblationRerun): AblationRerun {
  const {
    samples,
    originalOutput,
    outcomeChanged,
    flipThreshold,
    maxSuspects,
    pairSearchTop,
    maxNamedFlips,
    runner,
  } = owner;
  return {
    samples,
    originalOutput,
    outcomeChanged,
    flipThreshold,
    maxSuspects,
    pairSearchTop,
    maxNamedFlips,
    runner: (specs, run) => Reflect.apply(runner, owner, [specs, run]),
  };
}

export function fixedRestoration(owner: RestorationRerun): RestorationRerun {
  const { samples, originalOutput, outcomeChanged, flipThreshold, maxCandidates, runner } = owner;
  return {
    samples,
    originalOutput,
    outcomeChanged,
    flipThreshold,
    maxCandidates,
    runner: (units, run) => Reflect.apply(runner, owner, [units, run]),
  };
}

interface Missing {
  readonly available: readonly ContextUnit[];
  readonly sent: readonly ContextUnit[];
  readonly rerun?: RestorationRerun;
}
export function fixedLocalization(input: {
  readonly rerun?: AblationRerun;
  readonly missingContext?: Missing;
  readonly maxSuspects?: number;
}) {
  const { rerun, missingContext: missing, maxSuspects = defaults.maxSuspects } = input;
  const restore = missing?.rerun;
  return {
    maxSuspects,
    rerun: rerun && fixedRerun(rerun),
    missingContext: missing && {
      available: fixedTarget(missing.available),
      sent: fixedTarget(missing.sent),
      rerun: restore && fixedRestoration(restore),
    },
  };
}
