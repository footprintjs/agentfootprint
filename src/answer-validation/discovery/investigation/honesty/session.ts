import type { runFact } from '../../flow/chart.js';
import { readFindingProof, bindProofPin } from '../../replay/read.js';
import type { InvestigationBasis, FindingReview } from '../types.js';
import { candidate } from './declaration/candidate.js';
import { traceFor } from './observation/trace.js';
import { withheld } from './verdict/compare.js';

export type NativeFact = Awaited<ReturnType<typeof runFact>>;

/** This capability is pinned to one prior run. It deliberately has no way
 * to select, authorize or dispatch another business operation. */
export function session(
  result: NativeFact,
  basis: InvestigationBasis,
  current: () => boolean,
): FindingReview | undefined {
  if (!result.proof) return;
  const { record } = result.proof;
  const pin = bindProofPin(result.proof.pin);
  const { status, reason } = result.field;
  const expected = JSON.stringify(result.field);
  const live = () => current() && JSON.stringify(result.recheck()) === expected && current();
  const test = result.attempts[1]?.read.challenge;
  const trace = traceFor(result.field, test?.hypothesis ?? 'none', result.attempts.length > 1);
  let busy = false,
    closed = false,
    first: string | undefined;
  const review: FindingReview = {
    basis,
    pin,
    async check(raw) {
      if (closed || busy) return withheld();
      busy = true;
      try {
        const draft = candidate(raw, pin);
        if (!draft || draft.candidate === first || !live()) return withheld();
        const proof = await readFindingProof({ pin, read: () => record, authorize: current });
        if (proof.status !== 'recorded' || proof.facts.answer !== status || !live())
          return withheld();
        const { reviewChart } = await import('./run.js');
        if (!live()) return withheld();
        const reply = await reviewChart(draft, trace, first ? 0 : 1, reason);
        if (!live()) return withheld();
        if (reply.route === 'revise') first = draft.candidate;
        else closed = true;
        return reply;
      } catch {
        return withheld();
      } finally {
        busy = false;
      }
    },
  };
  return Object.freeze(review);
}
