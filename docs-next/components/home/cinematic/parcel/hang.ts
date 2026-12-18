/**
 * Which side of its parcel a tag hangs on, so that it covers nothing the shot is about. Pure arithmetic on the screen's
 * plane (`x` along the camera's right, `y` along its up, from the parcel), so it is tested on its own.
 */

/** Right of the parcel, left of it, under it, over it. */
export type Hang = 'right' | 'left' | 'under' | 'over';

/** Something on screen the tag must not cover, as a disc round its middle. */
export interface KeepOut {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** How much covering it costs against the others (a face: much more than a prop); 1 when absent. */
  readonly weight?: number;
}

/** How far a tag stands off its parcel. */
const GAP = 0.12;

/** Where the middle of a `w` × `h` tag hanging `hang` is, from the parcel: beside it, a tag hangs down from its string. */
export function hangAt(hang: Hang, w: number, h: number): readonly [number, number] {
  if (hang === 'right') return [GAP + w / 2, 0.06 - h / 2];
  if (hang === 'left') return [-(GAP + w / 2), 0.06 - h / 2];
  if (hang === 'under') return [0, -0.1 - h / 2];
  return [0, GAP + h / 2];
}

/** How deep a disc reaches into a box (0: they do not touch). */
const overlap = (cx: number, cy: number, w: number, h: number, { x, y, r, weight = 1 }: KeepOut) => {
  const dx = Math.max(0, Math.abs(x - cx) - w / 2);
  const dy = Math.max(0, Math.abs(y - cy) - h / 2);
  return Math.max(0, r - Math.hypot(dx, dy)) * weight;
};

/** The first side in `prefer` where the tag covers nothing; when every side covers something, the one that covers least (by weight). */
export function hangOf(w: number, h: number, keepOut: readonly KeepOut[], prefer: readonly Hang[] = ['right', 'left', 'over', 'under']): Hang {
  let best = prefer[0] ?? 'right';
  let least = Infinity;
  for (const hang of prefer) {
    const [cx, cy] = hangAt(hang, w, h);
    const covered = keepOut.reduce((sum, disc) => sum + overlap(cx, cy, w, h, disc), 0);
    if (covered === 0) return hang;
    if (covered < least) [best, least] = [hang, covered];
  }
  return best;
}
