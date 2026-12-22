import { expect, it } from 'vitest';
import { traceFor } from './trace.js';
it('keeps an unavailable source distinct from an incomplete scan', () => {
  const field = {
    id: 'one',
    status: 'unknown' as const,
    observations: [],
    readScopes: [],
    unreadScopes: [],
  };
  expect(traceFor({ ...field, reason: 'read-failed' }, 'none', false).evidence).toBe('unavailable');
  expect(traceFor({ ...field, reason: 'unchecked-scope' }, 'none', false).evidence).toBe(
    'incomplete',
  );
});
