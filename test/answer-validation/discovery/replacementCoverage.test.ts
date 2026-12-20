import { describe, expect, it, vi } from 'vitest';
import { finder, measure } from './policy/fixture.js';
import { setup } from './strategies.fixture.js';

describe.each(['find-inputs', 'read-missing-portion', 'refresh'] as const)(
  'same-snapshot coverage via %s',
  (action) => {
    it.each([0, 1000, 1001])('preserves same-revision coverage after %i ms', async (elapsed) => {
      const start = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
      try {
        for (const [examined, matches, complete] of [
          [1, 1, false],
          [96, 1, false],
          [96, 96, true],
          [100, 99, true],
        ] as const) {
          clock.mockReturnValue(start);
          const x = setup(
            [],
            {
              requests: [measure],
              finders: [{ ...finder, intent: 'measurement' }],
              delivery: 'strict',
              recovery: [action],
            },
            {
              matches: 96,
              usable: action === 'find-inputs' ? 0 : 96,
              complete: false,
              gaps: true,
              ...(action === 'refresh' && { observedAt: start - 1001 }),
            },
          );
          const dispatch = x.host.dispatch;
          x.host.dispatch = async (attempt, grant) => {
            if (attempt.action !== 'initial') clock.mockReturnValue(start + elapsed);
            const result = await dispatch(attempt, grant);
            if (attempt.action !== 'initial')
              Object.assign(result.receipt, { examined, matches, usable: matches });
            return result;
          };
          const report = await x.run();
          expect(x.calls.map((c) => c.action)).toEqual(['initial', action]);
          expect(report.delivery).toBe(complete ? 'verified' : 'withheld');
          if (complete) expect(report.fields[0].observations[0].usable).toBe(matches);
        }
      } finally {
        clock.mockRestore();
      }
    });
  },
);
