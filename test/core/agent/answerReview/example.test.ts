import { expect, it, vi } from 'vitest';

import { run } from '../../../../examples/features/136-answer-review.js';

it('the answer review example delivers the model’s revised answer and records the review', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    const answer = await run('Where does Alice live?');
    expect(answer).toBe(
      'The directory lookup came back empty, so I could not find where Alice lives.\n\n---\n\nNot sure — a lookup came back empty without saying what it searched.',
    );
    expect(log).toHaveBeenCalledWith(
      '[answer review]',
      JSON.stringify({ mode: 'facts', fired: true, shownFacts: 1, shownClaims: 0 }),
    );
  } finally {
    log.mockRestore();
  }
});
