/**
 * Unit tests — `answerReview/settle.ts`: every kind the review can show has
 * exactly one "what would settle it" row, and the carrier serves it.
 */

import { describe, expect, it } from 'vitest';

import { composeAnswerReview } from './carrier.js';
import type { PreAnswerReason } from './fold.js';
import { PRE_ANSWER_REASONS } from './reads.js';
import { SETTLES, settleOf } from './settle.js';

const factOf = (reason: string): PreAnswerReason =>
  ({
    reason,
    source: { kind: 'calls', calls: [{ toolCallId: 'c1', toolName: 'site_link_log' }] },
  } as unknown as PreAnswerReason);

describe('SETTLES — what would settle each fact the review can show', () => {
  it('has one row per kind the review can show, and none beyond', () => {
    expect(new Set(Object.keys(SETTLES))).toEqual(new Set<string>(PRE_ANSWER_REASONS));
  });

  it('answers nothing for a kind the review cannot show', () => {
    expect(settleOf('sources-conflict')).toBeUndefined();
  });

  it.each([...PRE_ANSWER_REASONS])('the carrier serves the row for %s on its fact line', (kind) => {
    const text = composeAnswerReview({ draft: 'd', facts: [factOf(kind)] })!.instruction;
    const line = text.split('\n').find((l) => l.includes('site_link_log call "c1"'));
    expect(line).toContain(`would settle it: ${SETTLES[kind as keyof typeof SETTLES]}`);
  });

  it('names the data and never tells the model to act on it', () => {
    for (const words of Object.values(SETTLES)) {
      expect(words).not.toMatch(/\b(you|your|now|retry|re-?read|reading|again|fetch)\b/i);
    }
  });
});

describe('the honest "not sure" answer', () => {
  it('asks for what was checked, what is missing, a labelled guess and what would settle it', () => {
    const text = composeAnswerReview({ draft: 'd', facts: [factOf('result-cut')] })!.instruction;
    expect(text).toContain('If the facts leave the question open, say so plainly');
    // An already-right draft is kept as it is — said BEFORE the open-question clause.
    expect(text.indexOf('If your draft already does, repeat it as it is.')).toBeLessThan(
      text.indexOf('If the facts leave the question open'),
    );
    expect(text).toContain('what you checked');
    expect(text).toContain('your best guess, labelled as a guess, with what it rests on');
    expect(text).toContain('(or that you have no basis for one)');
    expect(text).toContain('what would settle it (from the facts above)');
    expect(text).toContain('If your draft already does, repeat it as it is.');
  });
});
