/** A jump onto the stage, as a pure function of how far along it is. */
import { ease, lerp } from './math';

export interface Hop {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** How much it squashes as it lands (0 none). */
  readonly squash: number;
  /** How high in its arc it is (0 on the table, 1 at the top). */
  readonly arc: number;
  /** How far over it has flown (0 at the start, 1 there). */
  readonly fly: number;
}

/**
 * From `from` out of the ring's middle, over in an arc `high` tall, to `x, z`, with a small bounce (`bounce` tall) as
 * it lands. `k` is 0 to 1.
 */
export function jump(k: number, from: readonly [number, number], x: number, z: number, high: number, bounce = 0.04): Hop {
  const fly = ease.out(Math.min(1, k / 0.8));
  const arc = Math.sin(Math.PI * Math.min(1, k / 0.8));
  return {
    x: lerp(from[0], x, fly),
    y: high * arc + bounce * Math.sin(Math.PI * Math.max(0, (k - 0.8) / 0.2)),
    z: lerp(from[1], z, fly),
    squash: 0.12 * Math.sin(Math.PI * Math.max(0, (k - 0.75) / 0.25)),
    arc,
    fly,
  };
}
