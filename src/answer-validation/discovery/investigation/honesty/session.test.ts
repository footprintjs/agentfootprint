import { expect, it } from 'vitest';
import { session, type NativeFact } from './session.js';
import { setup } from '../../../../../test/answer-validation/discovery/strategies.fixture.js';

it.each(['proof-mismatch', 'proof-unavailable', 'not-released', 'review-failed'] as const)(
  'reports %s privately without inventing a branch',
  async (reason) => {
    const { run, calls } = setup([]);
    const result = await run();
    const field = result.fields[0];
    const proof = result.proofs[0];
    const live: NativeFact = {
      field,
      attempts: [],
      proof: reason === 'proof-unavailable' ? { ...proof, record: 'missing' } : proof,
      recheck: () => {
        if (reason === 'review-failed') throw new Error('sensitive host error');
        return reason === 'proof-mismatch' ? { ...field, status: 'unknown' } : field;
      },
    };
    const { factId, runId, revision } = proof.pin;
    const review = session(live, { factId, revision, call: 'first', sources: [] }, () =>
      reason === 'not-released' ? 'not-released' : undefined,
    );
    const draft = { factId, runId, revision, candidate: 'first', claim: 'present' as const };
    expect(await review?.checkWithRecord?.(draft)).toEqual({
      reason,
      decision: { route: 'withheld' },
      replay: { version: 1, attempts: [], stopped: 'before-review' },
    });
    expect(await review?.check(draft)).toEqual({ route: 'withheld' });
    expect(calls).toHaveLength(2);
  },
);
