import { draftCredit } from '../../answer-validation/scope/coverage.js';
import { coversRequest } from '../../answer-validation/requestedFacts/record.js';
import { checkedValues } from './values.js';
import { observationSupport } from '../../answer-validation/verification/observation/support.js';
import type { AnswerAssessment } from '../../core/agent/assessment/types.js';
import type { AnswerValidationReport } from '../../answer-validation/types.js';
import {
  explainRequestedFacts,
  type RequestedFactDisplay,
} from '../../answer-validation/explanation/index.js';
import { sha256Hex } from '../../lib/sha256.js';

/** Only the final answer and review variants contain display text. Status is separate. */
export type AnswerDelivery =
  | { readonly kind: 'verified' | 'review'; readonly text: string }
  | { readonly kind: 'withheld' | 'ask' | 'paused' | 'cancelled' | 'consumed' };

/** Host-owned policy for one settled answer. Use pure, repeatable permission checks. No setting can admit a rejected draft. */
export interface AnswerDeliveryOptions {
  /** Review labels authorized gaps. Strict requires complete verification. */
  readonly mode?: 'review' | 'strict';
  /** Check permission to display this turn at consumption time. */
  readonly allowed: () => boolean;
  /** Rechecked before delivery. Return undefined to suppress a field. */
  readonly authorizeField?: (field: string) => RequestedFactDisplay | undefined;
  /** Optional, separately authorized explanations for a settled reply. */
  readonly whatWasChecked?: import('./notes.js').CheckNotesOptions;
  /** Separately authorize settled prose after a successful lookup for human review. Default off. */
  readonly reviewProse?: (settled: string) => boolean;
  /** Cancels delivery. Supply the same signal to the invocation to stop execution. */
  readonly signal?: AbortSignal;
}

export const withheld = Object.freeze({ kind: 'withheld' } as const);
function review(text: string): AnswerDelivery {
  return {
    kind: 'review',
    text: 'Unable to verify the full answer. Human judgment required.\n' + text,
  };
}

/** A scalar can still be attributed in review when this is the only gap.
 * Other warnings retain their existing restrictions on scalar release. */
function onlyAttribution(assessment: AnswerAssessment, report: AnswerValidationReport) {
  const [gap] = assessment.reasons;
  return (
    assessment.standing === 'not-sure' &&
    assessment.reasons.length === 1 &&
    gap.reason === 'check-unreachable' &&
    gap.witness.length > 0 &&
    gap.witness.every((w) => {
      if (w.kind !== 'state' || w.key !== 'answerValidation') return false;
      const index = /^\/checks\/(0|[1-9]\d*)$/u.exec(w.path)?.[1];
      const row = report.checks[Number(index)];
      return row && observationSupport(row) === 'attributed';
    })
  );
}

/** Pure delivery decision except for explicit host authorization. */
export function decideDelivery(
  content: string,
  assessment: AnswerAssessment | undefined,
  report: AnswerValidationReport | undefined,
  options: AnswerDeliveryOptions,
): AnswerDelivery {
  if (!assessment || !content) return withheld;
  if (assessment.standing === 'ask') return { kind: 'ask' };
  const strict = options.mode === 'strict';
  const quiet = !assessment.reasons.length && !assessment.keptOut?.length;
  if (!report) {
    return !strict &&
      quiet &&
      assessment.checked.some((c) => c.ran > 0) &&
      assessment.checked.some((c) => c.of > 0 && c.check === 'result-shape') &&
      options.reviewProse?.(content) === true
      ? review(content)
      : withheld;
  }
  if (
    !report.schemaAccepted ||
    report.candidateDigest !== 'sha-256:' + sha256Hex(content) ||
    report.status === 'failed' ||
    report.failed !== 0 ||
    report.checks.some((row) => row.disposition === 'checked-fail') ||
    (report.status !== 'passed' && report.mode !== 'observe')
  )
    return withheld;
  const supported =
    quiet &&
    report.mode === 'enforce' &&
    draftCredit(report) === 'support' &&
    assessment.standing === 'known';
  // Even a complete match to the primary source can leave the asserted
  // value in doubt. Permission to describe a comparison never resolves it.
  const limited = report.checks.some((row) => observationSupport(row) === 'attributed');
  if (report.requestedFacts) {
    if (!options.authorizeField) return withheld;
    if (report.requestedFacts.status === 'provisional') return { kind: 'ask' };
    const parts = explainRequestedFacts({ content, report, authorize: options.authorizeField });
    if (!parts?.length) return withheld;
    const text = parts.map((item) => item.text).join(' ');
    if (
      quiet &&
      report.mode === 'enforce' &&
      report.status === 'passed' &&
      report.unreachable === 0 &&
      coversRequest(report) &&
      !limited &&
      report.requestedFacts.status === 'covered' &&
      parts.length === report.requestedFacts.count &&
      parts.every((item) => item.status === 'supported' && item.valueShown)
    ) {
      return { kind: 'verified', text };
    }
    return strict ? withheld : review(text);
  }
  // Never echo arbitrary typed fields, including a model's reason string.
  // A successful comparison can cover just one part of the candidate.
  if (options.authorizeField && (supported || (limited && onlyAttribution(assessment, report)))) {
    if (strict && limited) return withheld;
    const text = checkedValues(content, report, options.authorizeField);
    if (text) return limited ? review(text) : { kind: 'verified', text };
  }
  if (!strict && !supported) return review('I couldn’t establish all the requested facts.');
  return withheld;
}
