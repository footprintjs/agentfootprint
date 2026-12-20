import type { runFact } from '../../flow/chart.js';
import { readFindingProof, bindProofPin } from '../../replay/read.js';
import type {
  InvestigationBasis,
  FindingReview,
  FindingReviewAttempt,
  FindingReviewReason,
  FindingReviewRecord,
  FindingDraft,
} from '../types.js';
import { candidate } from './declaration/candidate.js';
import { traceFor } from './observation/trace.js';
import { withheld } from './verdict/compare.js';

function legacy(
  value: FindingReviewRecord['decision'],
): value is Awaited<ReturnType<FindingReview['check']>> {
  return value.note !== 'unavailable';
}

export type NativeFact = Awaited<ReturnType<typeof runFact>>;

/** One proof and at most two admitted attempts. All host-only fields are
 * outside the original check reply, including the more precise gap note. */
export function session(
  result: NativeFact,
  basis: InvestigationBasis,
  blocked: () => FindingReviewReason | undefined,
): FindingReview | undefined {
  if (!result.proof) return;
  const { record } = result.proof;
  const pin = bindProofPin(result.proof.pin);
  const { status, reason } = result.field;
  const expected = JSON.stringify(result.field);
  const test = result.attempts[1]?.read.challenge;
  const trace = traceFor(result.field, test?.hypothesis ?? 'none', result.attempts.length > 1);
  let busy = false,
    closed = false;
  let first: { id: string; attempt: FindingReviewAttempt } | undefined;
  function invalid(): FindingReviewReason | undefined {
    const prior = blocked();
    if (prior) return prior;
    const fresh = result.recheck();
    return (
      blocked() ??
      (JSON.stringify(fresh) === expected
        ? undefined
        : fresh.reason === 'denied'
        ? 'access-revoked'
        : 'proof-mismatch')
    );
  }
  async function evaluate<T>(
    raw: FindingDraft,
    project: (value: FindingReviewRecord) => T,
  ): Promise<T> {
    let started = false;
    const stop = (why: FindingReviewReason) =>
      project({
        decision: withheld(),
        reason: why,
        replay: Object.freeze({
          version: 1,
          attempts: Object.freeze([]),
          stopped: started ? 'during-review' : 'before-review',
        }),
      });
    if (closed) return stop('closed');
    if (busy) return stop('busy');
    busy = true;
    try {
      let draft;
      try {
        draft = candidate(raw, pin);
      } catch {
        return stop('invalid-draft');
      }
      if (!draft) return stop('invalid-draft');
      if (draft.candidate === first?.id) return stop('repeated-draft');
      let why = invalid();
      if (why) return stop(why);
      const proof = await readFindingProof({
        pin,
        read: () => record,
        authorize: () => !blocked(),
      });
      why = invalid();
      if (why) return stop(why);
      if (proof.status !== 'recorded') return stop('proof-unavailable');
      if (proof.facts.answer !== status) return stop('proof-mismatch');
      const { reviewChart } = await import('./run.js');
      why = invalid();
      if (why) return stop(why);
      started = true;
      let branch: FindingReviewAttempt | undefined;
      const decision = await reviewChart(draft, trace, first ? 0 : 1, reason, (attempt) => {
        branch = attempt;
      });
      why = invalid();
      if (why) return stop(why);
      if (!branch) return stop('review-failed');
      const attempts = Object.freeze(first ? [first.attempt, branch] : [branch]);
      if (decision.route === 'revise') first = { id: draft.candidate, attempt: branch };
      else closed = true;
      return project({
        decision,
        ...(decision.route === 'withheld' ? { reason: 'replacement-exhausted' as const } : {}),
        replay: Object.freeze({ version: 1, attempts }),
      });
    } catch {
      return stop('review-failed');
    } finally {
      busy = false;
    }
  }
  const review: FindingReview = {
    basis,
    pin,
    checkWithRecord: (raw) => evaluate(raw, (value) => value),
    check: (raw) =>
      evaluate(raw, ({ decision }) => {
        if (legacy(decision)) return decision;
        const { route, investigation, revisit } = decision;
        return { route, investigation, revisit };
      }),
  };
  return Object.freeze(review);
}
