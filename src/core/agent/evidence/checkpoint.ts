import type { AgentRunCheckpoint } from '../../runCheckpointTypes.js';
import { validCheckpointReview } from '../findings/dispute.js';
import { MAX_EVIDENCE_RECOVERY_CHARS } from './recovery.js';

/** Accept a spent recovery only with bounded feedback and a matching review, if supplied. */
export function validateEvidenceRecovery(c: Partial<AgentRunCheckpoint>): void {
  if (c.evidenceRecovery !== undefined) {
    const recovery = c.evidenceRecovery;
    const pending = recovery?.pending;
    if (
      recovery === null ||
      typeof recovery !== 'object' ||
      Array.isArray(recovery) ||
      recovery.revisionSpent !== true ||
      Object.keys(recovery).some(
        (key) => key !== 'revisionSpent' && key !== 'pending' && key !== 'findingsReview',
      ) ||
      !validCheckpointReview(recovery, c.runId, c.findingsLedger) ||
      (pending !== undefined &&
        (pending === null ||
          typeof pending !== 'object' ||
          Array.isArray(pending) ||
          Object.keys(pending).some((key) => key !== 'instruction' && key !== 'conclusion') ||
          (pending.conclusion !== undefined &&
            (typeof pending.conclusion !== 'string' ||
              pending.conclusion.length === 0 ||
              pending.conclusion.length > MAX_EVIDENCE_RECOVERY_CHARS)) ||
          typeof pending.instruction !== 'string' ||
          pending.instruction.length === 0 ||
          pending.instruction.length > MAX_EVIDENCE_RECOVERY_CHARS))
    ) {
      throw new TypeError(
        '[resumeOnError] checkpoint evidenceRecovery must carry a spent revision, optional bounded instruction and valid findings flags when present.',
      );
    }
  }
}
