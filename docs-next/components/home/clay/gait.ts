/**
 * How a figure walks on the clay floor, for both internals films: it strides while the story moves it and the reader
 * scrolls, stands still when the reader stops, and faces the way it goes (backwards when the reader scrolls back).
 */
import { clamp } from './math';

/** Turns from one heading towards another, the short way round, by `u` (0 to 1). */
export const turnTo = (from: number, to: number, u: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * u;

export class Gait {
  private readonly m = { p: 0, clock: 0, going: 0, facing: 1 };

  /** Once a frame: how fast the story is moving, and which way. */
  tick(p: number, clock: number) {
    const m = this.m;
    const dt = clock - m.clock;
    if (dt > 0 && dt < 0.5) {
      const speed = (p - m.p) / dt;
      if (Math.abs(speed) > 0.02) m.facing = clamp(m.facing + Math.sign(speed) * dt * 7, -1, 1);
      m.going += (clamp(Math.abs(speed) * 30) - m.going) * (1 - Math.exp(-dt * 10));
    } else m.going = 0;
    [m.p, m.clock] = [p, clock];
  }

  /** A figure whose path is `xAt`, `zAt` (by the story's moment): where it is, how much it walks, its heading and step. */
  walk(xAt: (p: number) => number, zAt: (p: number) => number, p: number) {
    const m = this.m;
    const [x, z] = [xAt(p), zAt(p)];
    const [vx, vz] = [(xAt(p + 0.004) - xAt(p - 0.004)) / 0.008, (zAt(p + 0.004) - zAt(p - 0.004)) / 0.008];
    const speed = Math.hypot(vx, vz);
    const walks = speed > 0.03 ? clamp(m.going) * Math.abs(m.facing) * clamp(speed / 30 + 0.3) : 0;
    const back = m.facing < 0 ? -1 : 1;
    return { x, z, walks, heading: Math.atan2(vx * back, vz * back), step: ((x + z) / 1.2) * back, stride: 1.2 * walks };
  }
}
