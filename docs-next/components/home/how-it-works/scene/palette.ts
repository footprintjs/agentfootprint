/** The film's colours: one per voice on the record, one per standing, and the room's own. */
import type { EntryFrom } from '../types';

export const GOLD = '#f3c35b';
export const NIGHT = '#05070b';
export const PAPER = '#f4f1ea';
export const INK = '#14161c';

/** Who a line came from: the badge's colour. The model's words are violet everywhere they appear. */
export const VOICE: Record<EntryFrom, string> = {
  person: '#ff8fa6',
  model: '#b59cff',
  tool: '#4fd1c5',
  'tool-declaration': '#4fd1c5',
  framework: GOLD,
  app: '#8fb4ff',
  verifier: '#7fdcff',
};
export const MODEL = VOICE.model;

/** How a standing is coloured. */
export const STANDING_TINT: Readonly<Record<string, string>> = {
  known: '#43e08d',
  consistent: '#6fb0ff',
  ask: '#6fb0ff',
  'not-sure': '#fbbf24',
  'not-assessed': '#b4b4c0',
};

/** What a recorded outcome looks like: passed, failed, or a gap the record notes. */
export const MARK = { pass: '#43e08d', fail: '#ff6b6b', gap: '#fbbf24' } as const;
export type Mark = keyof typeof MARK;
