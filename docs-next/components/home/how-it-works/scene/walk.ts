/**
 * How the footprint walks, as a pure function of the cursor: where it is, which way it goes, how it rocks from heel
 * to toe, and every step it takes. A step is taken each `STRIDE` of the way, and one more in place wherever it writes
 * the record (a stamp); each step leaves a print.
 */
import type { Step } from './prints';
import { clamp, through, win } from './math';

const STRIDE = 0.24;
const DP = 0.002;
/** The way to the glass, along the table: where a stamp's print points. */
const TO_GLASS = Math.PI / 2;

export interface WalkPose {
  readonly x: number;
  readonly z: number;
  /** Which way its face turns. */
  readonly turn: number;
  readonly lean: number;
  readonly lift: number;
}

export class Walk {
  readonly steps: readonly Step[];
  private readonly far: Float64Array;

  constructor(
    private readonly keys: readonly (readonly number[])[],
    private readonly stamps: readonly number[],
    end: number,
  ) {
    const n = Math.ceil(end / DP) + 1;
    this.far = new Float64Array(n);
    const steps: Step[] = [];
    let [x, z] = this.place(0);
    for (let i = 1; i < n; i++) {
      const [nx, nz] = this.place(i * DP);
      this.far[i] = this.far[i - 1]! + Math.hypot(nx - x, nz - z);
      if (Math.floor(this.far[i]! / STRIDE) > Math.floor(this.far[i - 1]! / STRIDE)) steps.push({ p: i * DP, x: nx, z: nz, heading: Math.atan2(nx - x, nz - z), left: steps.length % 2 === 1, writes: false });
      [x, z] = [nx, nz];
    }
    for (const p of stamps) {
      const [sx, sz] = this.place(p);
      /* just in front of it, where the camera sees the print and its threads start */
      steps.push({ p, x: sx + 0.04, z: sz + 0.15, heading: TO_GLASS, left: false, writes: true });
    }
    this.steps = steps.sort((a, b) => a.p - b.p);
  }

  private place(p: number): [number, number] {
    return [through(this.keys, p, 1), through(this.keys, p, 2)];
  }

  /** How far it has walked by `p`. */
  private walked(p: number): number {
    const i = clamp(p / DP, 0, this.far.length - 1);
    const lo = Math.floor(i);
    const hi = Math.min(this.far.length - 1, lo + 1);
    return this.far[lo]! + (this.far[hi]! - this.far[lo]!) * (i - lo);
  }

  at(p: number): WalkPose {
    const [x, z] = this.place(p);
    const [nx, nz] = this.place(p + 0.01);
    const speed = Math.hypot(nx - x, nz - z) / 0.01;
    const moving = Math.min(1, speed * 0.8);
    const across = speed > 1e-4 ? (nx - x) / Math.hypot(nx - x, nz - z) : 0;
    const way = across >= 0 ? 1 : -1;
    const phase = (this.walked(p) / STRIDE) % 1;
    /* a stamp: up on its toes, then down hard enough to leave a print */
    const stamp = Math.max(0, ...this.stamps.map((s) => Math.sin(Math.PI * win(s - 0.03, s, p))));
    return {
      x,
      z,
      turn: 0.12 + 0.32 * across * moving,
      lean: way * 0.2 * Math.sin(2 * Math.PI * phase) * moving + 0.16 * stamp,
      lift: 0.05 * Math.sin(Math.PI * phase) ** 2 * moving + 0.07 * stamp,
    };
  }
}
