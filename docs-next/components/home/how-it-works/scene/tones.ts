/** This page's colours: one per voice on the record, one per standing. The kit's own colours are in cinematic/look. */
import { GOLD, WORDS } from '../../cinematic';
import type { EntryFrom } from '../types';

/** Who a line came from: the badge's colour. The model's words are violet everywhere they appear. */
export const VOICE: Record<EntryFrom, string> = {
  person: '#ff8fa6',
  model: WORDS,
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
