/**
 * The shapes the sparks take: the bar of light peeling off the screen, a comet from one place to another, the wand's
 * sparkle trail to the pen's tip, the motes the set rises through, the check's reading line. Each is a pure function
 * of where it is going and how far along it is.
 */
import { QuadraticBezierCurve3, Vector3 } from 'three';
import { hash, lerp } from './math';
import type { Sparks } from './sparks';

const arc = (from: Vector3, to: Vector3, lift: number) =>
  new QuadraticBezierCurve3(from, from.clone().lerp(to, 0.5).add(new Vector3(0, lift, 0)), to);

/**
 * A bar of light leaving the screen: as wide as the screen at first (`across` is the screen's own sideways axis),
 * narrowing into a comet as it crosses to `to`. `u` is how far along it is.
 */
export function bar(sparks: Sparks, from: Vector3, to: Vector3, across: Vector3, width: number, u: number) {
  if (u <= 0 || u >= 1.2) return;
  const path = arc(from, to, 0.35);
  for (let i = 0; i < 46; i++) {
    const back = i * 0.012;
    const k = u - back;
    if (k < 0 || k > 1) continue;
    const spread = width * (1 - Math.min(1, k * 2.2)) ** 2;
    const fade = (1 - i / 46) * (u > 1 ? 1 - (u - 1) * 5 : 1);
    for (const side of [-1, -0.5, 0, 0.5, 1]) {
      if (spread < 0.02 && side !== 0) continue;
      sparks.light(path.getPoint(k).addScaledVector(across, side * spread * 0.5), side === 0 ? 0.11 : 0.07, fade, side === 0 ? '#ffffff' : '#9fdcff');
    }
  }
}

/** A comet from `from` to `to`, `u` of the way there, with a short tail. */
export function comet(sparks: Sparks, from: Vector3, to: Vector3, u: number, color: string, lift = 0.4) {
  if (u <= 0 || u >= 1) return;
  const path = arc(from, to, lift);
  for (let i = 0; i < 18; i++) {
    const k = u - i * 0.018;
    if (k < 0) break;
    sparks.light(path.getPoint(k), 0.12 - i * 0.005, 1 - i / 18, i === 0 ? '#ffffff' : color);
  }
}

/** The wand's sparkle trail: from the star to the pen's tip on the glass, glittering, and a burst at the tip. */
export function sparkle(sparks: Sparks, star: Vector3, tip: Vector3, clock: number, color: string) {
  const path = arc(star, tip, 0.5);
  const tick = Math.floor(clock * 30);
  for (let i = 0; i < 26; i++) {
    const k = i / 25;
    const jitter = new Vector3(hash(i + tick) - 0.5, hash(i * 3 + tick) - 0.5, hash(i * 7 + tick) - 0.5).multiplyScalar(0.06 * Math.sin(k * Math.PI));
    sparks.light(path.getPoint(k).add(jitter), 0.035 + hash(i * 5 + tick) * 0.05, 0.35 + 0.65 * k, hash(i * 11) > 0.6 ? '#ffffff' : color);
  }
  for (let i = 0; i < 8; i++) {
    const a = hash(i + tick * 1.7) * Math.PI * 2;
    const r = 0.04 + hash(i * 13 + tick) * 0.08;
    sparks.light(tip.clone().add(new Vector3(Math.cos(a) * r, Math.sin(a) * r, 0.02)), 0.05, 0.9 - r * 5, '#fff6d8');
  }
  sparks.light(tip, 0.2, 1, '#ffffff');
}

/** Motes climbing inside the curtain of light, below its ring. */
export function motes(sparks: Sparks, middle: Vector3, radius: number, height: number, much: number, clock: number) {
  if (much <= 0.01) return;
  for (let i = 0; i < 40; i++) {
    const a = hash(i) * Math.PI * 2 + clock * 0.3;
    const r = radius * Math.sqrt(hash(i + 50));
    const y = ((hash(i + 90) + clock * 0.25) % 1) * height;
    sparks.light(middle.clone().add(new Vector3(Math.cos(a) * r, y, Math.sin(a) * r)), 0.04, much * (1 - y / Math.max(0.01, height)) * 0.8, '#bfeaff');
  }
}

/** The check's reading line across the glass, from `left` to `right`. */
export function reading(sparks: Sparks, left: Vector3, right: Vector3, much: number) {
  if (much <= 0.01) return;
  for (let i = 0; i <= 30; i++) sparks.light(new Vector3().lerpVectors(left, right, i / 30), lerp(0.05, 0.08, hash(i)), much * 0.8, i % 3 ? '#ffe6a6' : '#ffffff');
}
