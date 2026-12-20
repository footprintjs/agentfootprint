import { typedEmit } from '../../../recorders/core/typedEmit.js';
import type { ResolvedEvidenceGate } from '../evidence/types.js';
import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../types.js';
import { coverageInForce, privateFieldsInForce } from '../../../redaction/runRedaction.js';
import type { TimeClaimOptions, TimeClaimDecision } from '../../../time/claim.js';
import type { PeriodFacts } from '../../../time/convert.js';

type Scope = TypedScope<AgentState>;
export interface TimeJudgement {
  readonly decision: TimeClaimDecision;
  readonly duration?: { readonly start: number; readonly end: number };
}

/** No access to protected text, including through the host's answer projector. */
export async function timeJudgementOf(
  scope: Scope,
  options: TimeClaimOptions,
  facts?: (name: string) => PeriodFacts | undefined,
): Promise<TimeJudgement> {
  if (
    coverageInForce(scope).state !== 'declared-none' ||
    privateFieldsInForce(scope) !== undefined
  ) {
    return { decision: { id: options.id, status: 'not-checked', reason: 'protected' } };
  }
  const { checkTimeClaim } = await import('../evidence/timeClaim.js');
  return checkTimeClaim(
    scope,
    options,
    scope.llmLatestContent ?? '',
    scope.evidenceRevisionSpent === true ? scope.timeScope?.[0] : undefined,
    facts?.(options.tool),
  );
}

/** A plain final answer can exhaust the budget without triggering a tool stop. */
export function revisionBudgetAvailable(scope: Scope): boolean {
  return (
    scope.iteration < scope.maxIterations &&
    scope.wrapUpAsked !== true &&
    !(scope.costBudgetHit === true && scope.costBudgetOnExceed === 'halt')
  );
}

/* Time and schema repair share the review opportunity. The ordinary
 * names-and-numbers check has its own once-per-turn latch. */
export function revisionAvailable(scope: Scope): boolean {
  return revisionBudgetAvailable(scope) && scope.answerReviewSpent !== true;
}

/** A rejected schema gives the projector no canonical value. Preserve
 * the prior decision and let the existing rails boundary withhold it. */
export function failedTimeCandidate(scope: Scope, gate: ResolvedEvidenceGate): void {
  if (!gate.timeClaim) return;
  const afterRevision = scope.evidenceRevisionSpent === true;
  const first = afterRevision ? scope.timeScope?.[0] : undefined;
  const timeClaim: TimeClaimDecision = {
    id: gate.timeClaim.id,
    status: 'not-checked',
    reason: 'schema-rejected',
    ...(first?.status === 'overclaim' && { repair: 'unconfirmed' }),
  };
  scope.timeScope = first ? [first, timeClaim] : [timeClaim];
  const refused = gate.posture === 'rails';
  if (refused)
    scope.unsupportedValues = {
      values: [],
      candidates: 0,
      revised: afterRevision,
      refused,
      posture: gate.posture,
    };
  typedEmit(scope, 'agentfootprint.agent.evidence_checked', {
    iteration: scope.iteration,
    posture: gate.posture,
    candidates: 0,
    lookedUp: 0,
    unsupported: [],
    action: refused ? 'refused' : 'flagged',
    timeClaim,
    afterRevision,
  });
}
