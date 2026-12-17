/** Shots on the film's cursor: each key holds a named frame from an angle, and the camera eases between two keys. */

/** A shot: when it is held, what it holds (a frame's name) and from which angle. */
export interface ShotKey<F extends string = string> {
  readonly at: number;
  readonly frame: F;
  readonly yaw: number;
  readonly pitch: number;
}

export const shot = <F extends string>(at: number, frame: F, yaw: number, pitch: number): ShotKey<F> => ({ at, frame, yaw, pitch });

/** The two keys `p` is between, and how far along. `shots` is sorted by `at`. */
export function shotAt<F extends string>(shots: readonly ShotKey<F>[], p: number): { from: ShotKey<F>; to: ShotKey<F>; k: number } {
  let i = shots.findIndex((s) => s.at > p);
  if (i < 0) i = shots.length - 1;
  const from = shots[Math.max(0, i - 1)]!;
  const to = shots[i]!;
  return { from, to, k: from === to ? 1 : Math.min(1, Math.max(0, (p - from.at) / (to.at - from.at))) };
}
