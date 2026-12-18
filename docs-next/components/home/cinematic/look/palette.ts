/**
 * The kit's colours: the site's brand yellow (its --yellow token), the room's own, the violet of words that are not
 * evidence, and the outcome marks (the site's status tokens --s-green, --s-red, --s-amber, as on a dark page).
 */

export const GOLD = '#ffc700';
export const NIGHT = '#05070b';
export const PAPER = '#f4f1ea';
export const INK = '#14161c';

/** Words that are someone's words, not evidence (a model's): violet, everywhere they appear. */
export const WORDS = '#b59cff';

/** What a recorded outcome looks like: passed, failed, or a gap the record notes. */
export const MARK = { pass: '#4ade80', fail: '#f87171', gap: '#fbbf24' } as const;
export type Mark = keyof typeof MARK;

/** The glyph each outcome mark carries. */
export const GLYPH: Record<Mark, string> = { pass: '✓', fail: '✕', gap: '!' };
