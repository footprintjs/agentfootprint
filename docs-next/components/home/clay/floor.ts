/**
 * The clay floor both internals films stand on (/how-it-works and /how-we-debug): where You, the record board and
 * the model in its ring of tools stand, the land's colours, the sky, and the colour of each kind of line. Shared so
 * the two pages are one set: the same place, the same colours for the same things. What happens on the floor, and
 * when, is each page's own (its scene/script.ts).
 */

/**
 * Where things stand on the floor, from left to right: your app's plan, You, the record, and the model in the middle of
 * a ring of tools. `tool` is the weather station, the one tool these runs use; it stands on the ring, nearest the record.
 */
export const X = { app: -18.8, you: -13.3, record: -5, tool: 8.4, model: 13 } as const;
/** How far back the model and its ring stand (the record and You stand at the front, near 0). */
export const RING = { z: -3.4, r: 4.9 } as const;
/** A place on the ring around the model: 0° to its right, 90° behind it, 270° in front (left open, so it can be seen). */
export const onRing = (deg: number) => ({ x: X.model + RING.r * Math.cos((deg * Math.PI) / 180), z: RING.z - RING.r * Math.sin((deg * Math.PI) / 180) });
/** The weather station's place on the ring. */
export const TOOL = { x: X.tool, z: onRing(200).z } as const;
/**
 * Where the other tools stand on the ring, however many the run registered: first the places the camera sees past
 * the model (back left, right, front right), then the ones behind its head. The front stays open, and the weather
 * station keeps its place.
 */
const SPOTS = [135, 40, 6, 334, 100, 70] as const;
export const ringSpots = (n: number) => Array.from({ length: n }, (_, i) => SPOTS[i] ?? 100 - (i - SPOTS.length + 1) * 12);
/** How a station looks, by its tool's name; any other name gets a dial. */
export type StationLook = 'search' | 'files' | 'calendar' | 'notes' | 'dial';
export const lookOf = (name: string): StationLook => (['search', 'files', 'calendar', 'notes'].includes(name) ? (name as StationLook) : 'dial');
/** The land takes the colour of what stands on it. */
export const LAND = [[X.app, '#8a70f5'], [X.you, '#ff8fab'], [X.record, '#ffc933'], [X.tool, '#2bb3a0'], [X.model, '#a996f2']] as const;
/** The night sky, and the day sky the floor wears when the page is light. Same two as the vizfootprint floor. */
export const SKY = '#1d1446';
export const DAY = '#cfe3ff';
/** The page's own choice of light or dark: the floor follows it. */
export const isDay = () => typeof document !== 'undefined' && !document.documentElement.classList.contains('dark');

/** Where a line of the record came from. The stage that wrote it is a separate thing. */
export type LineFrom = 'person' | 'model' | 'tool' | 'tool-declaration' | 'framework' | 'app' | 'verifier';
/** The colour of a line's source. The model's words have none: they are drawn dashed. */
export const SOURCE: Readonly<Record<LineFrom, string>> = {
  person: '#ff4f7b',
  framework: '#f5b800',
  tool: '#0fa892',
  'tool-declaration': '#ff7a45',
  app: '#7c5cf0',
  verifier: '#2f74f5',
  model: '#8a8799',
};

export const GOLD = '#ffc700';
export const VIOLET = '#6747cb';
/** The edge of anything the model said: dashed, never solid. */
export const DASH = '#7d7a90';
