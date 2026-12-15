import { reasonEntry } from '../reasons.js';
import type { AnswerAssessment } from '../types.js';
import { decide, type Visit } from './chart.js';

type Summary = Pick<AnswerAssessment, 'reasons' | 'support' | 'checked' | 'keptOut'>;

/** The assessment owns the evidence. STAND consumes only decisions about it. */
export function standingFor(summary: Summary, path?: Visit[]) {
  return decide(
    {
      get withheld() {
        return !!summary.keptOut?.length;
      },
      get hasReason() {
        return summary.reasons.length > 0;
      },
      get needsInput() {
        return summary.reasons.some((item) => reasonEntry(item.reason).class === 'ask');
      },
      get supported() {
        return summary.support !== undefined;
      },
      get ran() {
        return summary.checked.some((check) => check.ran > 0);
      },
    },
    path,
  );
}

/** Reconstruct the branch path from an already admitted assessment. No host calls. */
export function explainStanding(assessment: AnswerAssessment): readonly Visit[] | undefined {
  const steps: Visit[] = [];
  const expected = standingFor(assessment, steps);
  if (expected.standing !== assessment.standing || expected.assessment !== assessment.assessment)
    return undefined;
  return steps;
}
