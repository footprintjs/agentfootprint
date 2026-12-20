import { expect, it } from 'vitest';
import { reviewMeter } from '../../../examples/features/154-finding.js';

it('reopens the example meter review with the original and replacement decisions', async () => {
  const review = await reviewMeter();
  expect(review?.decision.route).toBe('supported');
  expect(review?.replay).toEqual({
    version: 1,
    attempts: [
      { claim: 'absent', evidence: 'match', branch: 'repair', route: 'revise' },
      { claim: 'present', evidence: 'match', branch: 'accept', route: 'supported' },
    ],
  });
});
