import type { AblationRunStats } from './types.js';

/** Only the intervention uses majority voting. An unchanged run must always reproduce. */
export function assessBaseline(
  stats: AblationRunStats,
  reference: 'prior-run' | 'baseline-arm' = 'prior-run',
) {
  // The first baseline answer cannot independently corroborate itself.
  const comparisons = stats.samples - (reference === 'baseline-arm' ? 1 : 0);
  return {
    ...stats,
    baselineCheck: {
      rule: 'zero-flips' as const,
      reference,
      comparisons,
      stable: comparisons > 0 && stats.flips === 0,
    },
  };
}
