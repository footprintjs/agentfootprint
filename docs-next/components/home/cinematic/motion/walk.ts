/**
 * How the postman walks, as a pure function of the cursor: where he is, which way he faces, where his stride is and
 * how much he is walking. His way is a list of keys `[p, x, z, turn]`; between two keys he walks, facing where he goes,
 * and at a key he turns to face what he came for.
 */
import { clamp, ease, through, win } from './math';

/** One step's length: a pair of steps is one turn of the stride. */
const STEP = 0.19;
const DP = 0.002;

export interface Gait {
  readonly x: number;
  readonly z: number;
  readonly turn: number;
  readonly phase: number;
  readonly moving: number;
}

/** The shorter way round from angle `a` to `b`, `k` of the way. */
const turnTo = (a: number, b: number, k: number) => {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * k;
};

export class Walk {
  private readonly far: Float64Array;

  constructor(
    private readonly keys: readonly (readonly number[])[],
    end: number,
  ) {
    const n = Math.ceil(end / DP) + 1;
    this.far = new Float64Array(n);
    let [x, z] = this.place(0);
    for (let i = 1; i < n; i++) {
      const [nx, nz] = this.place(i * DP);
      this.far[i] = this.far[i - 1]! + Math.hypot(nx - x, nz - z);
      [x, z] = [nx, nz];
    }
  }

  private place(p: number): [number, number] {
    return [through(this.keys, p, 1), through(this.keys, p, 2)];
  }

  /** How far he has walked by `p`. */
  private walked(p: number): number {
    const i = clamp(p / DP, 0, this.far.length - 1);
    const lo = Math.floor(i);
    const hi = Math.min(this.far.length - 1, lo + 1);
    return this.far[lo]! + (this.far[hi]! - this.far[lo]!) * (i - lo);
  }

  /** The turn he stands at: the last key's, eased round to the next key's as he arrives. */
  private standing(p: number): number {
    const keys = this.keys;
    const i = keys.findIndex((k) => k[0]! > p);
    if (i < 0) return keys.at(-1)![3]!;
    if (i === 0) return keys[0]![3]!;
    const [a, b] = [keys[i - 1]!, keys[i]!];
    return turnTo(a[3]!, b[3]!, ease.inOut(win(0.6, 1, (p - a[0]!) / (b[0]! - a[0]!))));
  }

  at(p: number): Gait {
    const [x, z] = this.place(p);
    const [nx, nz] = this.place(p + 0.01);
    const speed = Math.hypot(nx - x, nz - z) / 0.01;
    const moving = clamp(speed * 0.55);
    const heading = speed > 1e-3 ? Math.atan2(nx - x, nz - z) : 0;
    return { x, z, turn: turnTo(this.standing(p), heading, moving), phase: (this.walked(p) / STEP) * Math.PI, moving };
  }
}
