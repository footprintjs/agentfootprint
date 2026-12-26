import type { IntegrityReading } from '../integrityReasons.js';
import { reasonsOf, readReasonDetails, type RetainedReasonState } from '../reasonDetails.js';
import { standingFor } from '../stand/index.js';
import type { AnswerAssessment, AssessmentReasonDetail } from '../types.js';
import type { WarningContext } from '../warningContext.js';

/** Finish the standing only after the fold knows whether it read withheld state. */
export function composeWarning(
  gathered: WarningContext,
  integrity: IntegrityReading,
  declarationAddresses: ReadonlyMap<number, number> | undefined,
  retain: RetainedReasonState,
  consultation: AssessmentReasonDetail | undefined,
): AnswerAssessment {
  const { asked, from, g, current, coverage, state, admission, results, historyCalls, begins } =
    gathered;
  if (asked.size > 0) {
    const withheld = { reasons: [], checked: [], turnFrom: from, keptOut: [...asked].sort() };
    return { ...standingFor(withheld), ruleVersion: 2, ...withheld };
  }
  const detail = readReasonDetails(
    g,
    current,
    coverage,
    state,
    admission.settlements?.byKey,
    retain,
  );
  const reasons = reasonsOf(
    g,
    {
      state,
      turnResults: results,
      historyCalls,
      turnBegins: begins,
      declarationAddresses,
      failureCategories: detail.failureByHistory,
      declaredFailures: detail.declaredByHistory,
    },
    detail,
    consultation,
  );
  const verdict = standingFor({
    reasons,
    checked: g.checked,
    support: g.support,
    compared: g.compared,
  });
  return {
    ...verdict,
    ruleVersion: 2,
    ...(g.compared && { compared: true as const }),
    ...(g.comparisonsTruncated && { comparisonsTruncated: true as const }),
    reasons,
    ...(verdict.assessment === 'known' && g.support !== undefined && { support: g.support }),
    checked: g.checked,
    turnFrom: from,
    ...(g.citations !== undefined && { citations: g.citations }),
    ...(g.timeScope !== undefined && { timeScope: g.timeScope }),
    ...(integrity.notes.length > 0 && { notes: integrity.notes }),
  };
}
