/**
 * Unit tests — `answerReview/reads.ts`: the reasons the pre-answer fold can
 * find are DERIVED from the reason table here, so `PRE_ANSWER_REASONS` cannot
 * drift from `REASONS` or from `PRE_ANSWER_KEYS`.
 */

import { describe, expect, it } from 'vitest';

import { REASONS } from '../assessment/reasons.js';
import { PRE_ANSWER_KEYS, PRE_ANSWER_REASONS } from './reads.js';

/** The key a reason row's `reads` text names first (`'findingsLedger: …'` → `findingsLedger`). */
const firstKey = (reads: string): string => reads.split(/[\s:]/, 1)[0] ?? '';

describe('PRE_ANSWER_REASONS — the kinds the review can see', () => {
  it('equals the table rows the pre-answer fold can produce', () => {
    const derived = REASONS.filter((row) => {
      const key = firstKey(String(row.reads));
      if (row.source === 'answer') return false; // exists only after the answer
      if (row.reason === 'stopped-early') return false; // the review skips a stopped turn first
      if (!(PRE_ANSWER_KEYS as ReadonlySet<string>).has(key)) return false;
      // The fold keeps only the findings ledger's `period` rows (`fold.ts`).
      return key !== 'findingsLedger' || row.reason.startsWith('period-');
    }).map((row) => row.reason);
    expect([...PRE_ANSWER_REASONS].sort()).toEqual([...derived].sort());
  });
});
