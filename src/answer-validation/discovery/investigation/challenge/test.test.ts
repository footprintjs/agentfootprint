import { it, expect } from 'vitest';
import { testFor } from './test.js';
it.each([
  ['next-scope', 'scope-gap'],
  ['resolve-identity', 'identity-gap'],
  ['find-inputs', 'measurement-gap'],
  ['read-missing-portion', 'scope-gap'],
  ['refresh', 'none'],
  ['retry-same-scope', 'none'],
] as const)('pins the declared alternative for %s', (action, hypothesis) => {
  const t = testFor(action);
  expect(t.hypothesis).toBe(hypothesis);
  expect(Object.isFrozen(t)).toBe(true);
});
