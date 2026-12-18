/**
 * The shapes the sparks take: the bar of light peeling off the screen, a comet from one place to another, and the
 * motes the cast rises through. Each is a pure function of where it is going and how far along it is.
 */
import { QuadraticBezierCurve3, Vector3 } from 'three';
import { hash } from '../motion/math';
import type { Sparks } from './sparks';

const arc = (from: Vector3, to: Vector3, lift: number) =>
  new QuadraticBezierCurve3(from, from.clone().lerp(to, 0.5).add(new Vector3(0, lift, 0)), to);

/**
 * A bar of light leaving the screen: as wide as the screen at first (`across` is the screen's own sideways axis),
 * narrowing into a comet as it crosses to `to`. `u` is how far along it is.
 */
export function bar(sparks: Sparks, from: Vector3, to: Vector3, across: Vector3, width: number, u: number, core = '#ffffff', edge = '#9fdcff') {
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
      sparks.light(path.getPoint(k).addScaledVector(across, side * spread * 0.5), side === 0 ? 0.11 : 0.07, fade, side === 0 ? core : edge);
    }
  }
}

/** A comet from `from` to `to`, `u` of the way there, with a short tail. */
export function comet(sparks: Sparks, from: Vector3, to: Vector3, u: number, color: string, lift = 0.4, head = '#ffffff') {
  if (u <= 0 || u >= 1) return;
  const path = arc(from, to, lift);
  for (let i = 0; i < 18; i++) {
    const k = u - i * 0.018;
    if (k < 0) break;
    sparks.light(path.getPoint(k), 0.12 - i * 0.005, 1 - i / 18, i === 0 ? head : color);
  }
}

/** Motes climbing inside the curtain of light, below its ring. */
export function motes(sparks: Sparks, middle: Vector3, radius: number, height: number, much: number, clock: number, color = '#bfeaff') {
  if (much <= 0.01) return;
  for (let i = 0; i < 40; i++) {
    const a = hash(i) * Math.PI * 2 + clock * 0.3;
    const r = radius * Math.sqrt(hash(i + 50));
    const y = ((hash(i + 90) + clock * 0.25) % 1) * height;
    sparks.light(middle.clone().add(new Vector3(Math.cos(a) * r, y, Math.sin(a) * r)), 0.04, much * (1 - y / Math.max(0.01, height)) * 0.8, color);
  }
}
