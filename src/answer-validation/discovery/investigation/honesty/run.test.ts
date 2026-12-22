import { it, expect } from 'vitest';
import { reviewChart } from './run.js';
import { traceFor } from './observation/trace.js';
import type { FindingField } from '../../types.js';

it.each([
  ['ambiguous-identity', 'target'],
  ['missing-finder', 'goal'],
  ['unchecked-scope', 'coverage'],
  ['read-failed', 'result'],
] as const)(
  'revisits a recorded role on %s and stops a second false negative',
  async (reason, revisit) => {
    const field: FindingField = {
      id: 'f',
      status: 'unknown',
      observations: [],
      reason,
      readScopes: [],
      unreadScopes: [],
    };
    const trace = traceFor(field, 'none', false);
    const draft = {
      factId: 'f',
      runId: 'r',
      revision: 'rev',
      claim: 'absent' as const,
      candidate: 'a',
    };
    expect(await reviewChart(draft, trace, 1, reason)).toMatchObject({ route: 'revise', revisit });
    expect(await reviewChart({ ...draft, candidate: 'b' }, trace, 0, reason)).toEqual({
      route: 'withheld',
    });
  },
);
