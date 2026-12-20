import { libraryLimitClauses } from './results/library-did/stage.js';
import { retrievalWarningClauses } from './results/retrieval/stage.js';
import {
  evictedCallOutcomes,
  settledSiblingWitness,
  type EvictedCallOutcomes,
} from './callStandingWords.js';
import { legacyConflictWitness } from './conflicts.js';
import { dispatchProofWitness } from './entryEvidence.js';
import { isExecutionClaimWitness } from './answer/receipt/record.js';
import type {
  AnswerAssessment,
  AssessmentPointer,
  AssessmentReason,
  AssessmentReasonDetail,
  AssessmentReasonSource,
} from './types.js';

/**
 * The fold's sources and any display names the app declared. For calls that
 * did not complete, the source carries the outcome even without a display name.
 */
export interface StandingNames {
  readonly sources: ReadonlyMap<AssessmentReason, AssessmentReasonSource>;
  readonly displayNames: ReadonlyMap<string, string>;
  readonly details?: ReadonlyMap<AssessmentReason, AssessmentReasonDetail>;
  readonly libraryLimits?: ReadonlyMap<AssessmentReason, readonly string[]>;
  readonly retrievalWarnings?: ReadonlyMap<AssessmentReason, readonly string[]>;
  readonly skippedSteps?: number;
  readonly windowDrops?: number;
  readonly batchRefused?: true;
  readonly settledSiblings?: number;
  readonly evictedOutcomes?: EvictedCallOutcomes;
  readonly libraryLimitsGap?: true;
  readonly dispatchProofGap?: true;
  readonly legacyConflictGap?: true;
  readonly omitDeclaredWhy?: true;
  readonly answerValidationGap?: true;
  readonly submittedSourcesConflict?: true;
  readonly executionClaimContradiction?: true;
  readonly executionClaimUnverified?: true;
  readonly activityUnverified?: true;
  readonly absenceUnverified?: true;
  readonly timeScopeLine?: string;
  readonly timeClauses?: ReadonlyMap<AssessmentReason, string>;
}

/** Reconstruct exact older warning variants from the same retained evidence. */
export function recordedStandingNameVariants(
  reasons: readonly AssessmentReason[],
  names: StandingNames,
): readonly StandingNames[] {
  const { legacyConflictGap, ...earlierFacts } = names;
  const versions = [names];
  if (
    legacyConflictGap &&
    reasons.includes('check-unreachable') &&
    (names.dispatchProofGap || names.answerValidationGap)
  ) {
    versions.push(earlierFacts);
  }
  const details = names.details;
  if (!details?.size) return versions;
  const generic = versions.map((facts) => ({ ...facts, details: new Map() }));
  const hasWhy = [...details.values()].some((detail) =>
    detail.toolSays?.entries.some(({ why }) => why !== undefined),
  );
  const subjectsOnly = hasWhy
    ? versions.map((facts) => ({ ...facts, omitDeclaredWhy: true as const }))
    : [];
  return [...versions, ...subjectsOnly, ...generic];
}

/** The fold's sources keyed by reason — what {@link StandingNames} carries. */
export function sourcesByReason(
  a: AnswerAssessment,
): ReadonlyMap<AssessmentReason, AssessmentReasonSource> {
  return new Map(a.reasons.map((r) => [r.reason, r.source] as const));
}

/** Each recorded cause of an unreachable check owns its witness pointers. */
export function unreachableWitnessGroups(witnesses: readonly AssessmentPointer[]) {
  return {
    libraryLimits: witnesses.filter(
      (p) =>
        p.kind === 'state' &&
        (p.key === 'libraryResultLimitsIncomplete' ||
          (p.key === 'libraryResultLimits' && p.path === '/length')),
    ),
    conflict: witnesses.filter(legacyConflictWitness),
    dispatch: witnesses.filter(dispatchProofWitness),
    validator: witnesses.filter(
      (pointer) => pointer.kind === 'state' && pointer.key === 'answerValidation',
    ),
  };
}

/** The committed facts the live and rebuilt line share. */
export function standingFactsOf(
  assessment: AnswerAssessment,
  displayNames: ReadonlyMap<string, string>,
  state?: Readonly<Record<string, unknown>>,
  retainedSettlements?: () => unknown,
): StandingNames {
  const libraryLimits = libraryLimitClauses(assessment, displayNames, state);
  const retrievalWarnings = retrievalWarningClauses(assessment, state);
  const skippedSteps = assessment.reasons.find((r) => r.reason === 'step-skipped')?.witness.length;
  const windowDrops = assessment.reasons.find((r) => r.reason === 'result-dropped-from-window')
    ?.witness.length;
  const settlements = assessment.reasons.find((r) => r.reason === 'call-not-completed')?.witness;
  const settledSiblings = settlements?.filter(settledSiblingWitness).length;
  const evictedOutcomes = evictedCallOutcomes(settlements, state, retainedSettlements);
  const batchRefused = settlements?.some(
    (pointer) =>
      pointer.kind === 'history' &&
      pointer.path === '/toolResultExecution' &&
      pointer.toolCallId === undefined,
  );
  const unreachable = assessment.reasons.find((r) => r.reason === 'check-unreachable')?.witness;
  const gaps = unreachable === undefined ? undefined : unreachableWitnessGroups(unreachable);
  const unsupported = assessment.reasons.find((r) => r.reason === 'unsupported-claim')?.witness;
  const operational = (path: string) =>
    unreachable?.some(
      (p) => p.kind === 'state' && p.key === 'answerExecutionClaims' && p.path === path,
    );
  const timeScopeLine = assessment.timeScope?.at(-1)?.line;
  return {
    ...(operational('/operational/activity') && { activityUnverified: true as const }),
    ...(operational('/operational/absence') && { absenceUnverified: true as const }),
    ...(assessment.timeScope && { timeClauses: timeClausesOf(assessment) }),
    ...(timeScopeLine !== undefined && { timeScopeLine }),
    ...(libraryLimits !== undefined && { libraryLimits }),
    ...(retrievalWarnings !== undefined && { retrievalWarnings }),
    sources: sourcesByReason(assessment),
    displayNames,
    details: new Map(
      assessment.reasons.flatMap(({ reason, detail }) =>
        detail === undefined ? [] : [[reason, detail] as const],
      ),
    ),
    ...(skippedSteps !== undefined && { skippedSteps }),
    ...(windowDrops !== undefined && { windowDrops }),
    ...(batchRefused && { batchRefused: true as const }),
    ...(settledSiblings !== undefined && { settledSiblings }),
    ...(evictedOutcomes !== undefined && { evictedOutcomes }),
    ...(gaps?.libraryLimits.length && { libraryLimitsGap: true as const }),
    ...(gaps?.dispatch.length && { dispatchProofGap: true as const }),
    ...(gaps?.conflict.length && { legacyConflictGap: true as const }),
    ...(gaps?.validator.length && { answerValidationGap: true as const }),
    ...(assessment.citations?.conflicts?.length && { submittedSourcesConflict: true as const }),
    ...(unsupported?.length &&
      unsupported.every(isExecutionClaimWitness) && { executionClaimContradiction: true as const }),
    ...(unreachable?.length &&
      unreachable.every(isExecutionClaimWitness) && { executionClaimUnverified: true as const }),
  };
}

/** Do not attribute host-declared sample bounds to a tool or a missing claim to a validator. */
function timeClausesOf(assessment: AnswerAssessment): ReadonlyMap<AssessmentReason, string> {
  const clauses = new Map<AssessmentReason, string>();
  for (const { reason, witness } of assessment.reasons) {
    if (!witness.every((p) => p.kind === 'state' && p.key === 'timeScope')) continue;
    if (reason === 'coverage-gap')
      clauses.set(reason, 'the reported samples do not cover the requested period');
    if (reason === 'claim-unsettled')
      clauses.set(reason, 'the time scope of the answer was not checked');
  }
  return clauses;
}
