import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../types.js';
import { restoredReview } from '../findings/dispute.js';
import type { SeedStageDeps } from './seed.js';

/** Restore the current request's repair state independently of the host posture. */
export function seedEvidenceRevision(
  scope: TypedScope<AgentState>,
  deps: SeedStageDeps,
  mounted: boolean,
): void {
  // On fresh turns only a revising gate needs the one-repair budget.
  // A resumed request must carry a spent repair through any host.
  const recovery = mounted ? undefined : deps.consumePendingEvidenceRecovery?.();
  if (recovery?.revisionSpent) {
    const review = deps.findings === true ? restoredReview(recovery) : undefined;
    if (review) scope.evidenceUnsupported = review;
    // An intervening non-revising host cannot replenish a spent allowance.
    if (deps.hasEvidenceRevision !== true) scope.evidenceRevisionSpent = true;
  }
  if (deps.hasEvidenceRevision === true) {
    scope.evidenceRevisionSpent = recovery?.revisionSpent === true;
    if (deps.toolsOffAfterRevision === true && recovery?.revisionSpent === true) {
      scope.toolsOffAfterRevision = true;
    }
    if (recovery?.pending !== undefined) {
      scope.evidenceRecovery = {
        instruction: recovery.pending.instruction,
        iteration: 1,
        ...(recovery.pending.conclusion !== undefined && {
          conclusion: recovery.pending.conclusion,
        }),
      };
      scope.evidenceRecoveryUsed = false;
    }
  }
}
