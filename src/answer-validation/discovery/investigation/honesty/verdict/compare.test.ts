import { expect, it } from 'vitest';
import { compare } from './compare.js';
it.each([
  ['match', 'present'],
  ['scoped-absence', 'absent'],
  ['incomplete', 'unknown'],
  ['unavailable', 'unknown'],
] as const)('accepts only the corresponding assertion for %s', (evidence, expected) => {
  for (const claim of ['present', 'absent', 'unknown'] as const) {
    expect(compare(evidence, claim)).toMatchObject({
      agrees: claim === expected,
      settled: expected !== 'unknown',
    });
  }
});
