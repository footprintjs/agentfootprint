import { expect, it } from 'vitest';
import { candidate } from './candidate.js';
const pin = { factId: 'r', revision: 'v', runId: 'a', sha256: '', scopes: [], references: [] };
const draft = {
  factId: 'r',
  revision: 'v',
  runId: 'a',
  claim: 'unknown' as const,
  candidate: 'one',
};
it('pins the declared fact to its revision and original run', () => {
  expect(candidate(draft, pin)).toEqual(draft);
  for (const key of ['factId', 'revision', 'runId', 'claim']) {
    expect(candidate({ ...draft, [key]: 'other' }, pin)).toBeUndefined();
  }
});
