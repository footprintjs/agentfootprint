/** Ported from the vizfootprint site (src/home/film/math.ts): small timing helpers. Everything in the scene is worked out from a cursor with these. */
export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** How far x is through the window [a, b], held to 0..1. */
export const win = (a: number, b: number, x: number) => clamp((x - a) / (b - a));
/** 1 between two moments of the story, with a soft way in and out. */
export const between = (a: number, b: number, p: number, edge = 0.04) => win(a, a + edge, p) * (1 - win(b - edge, b, p));
export const ease = {
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  in: (t: number) => t * t * t,
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  back: (t: number) => {
    const u = t - 1;
    return 1 + 2.70158 * u * u * u + 1.70158 * u * u;
  },
  bounce: (t: number) => {
    const n = 7.5625;
    const d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t - 1.5 / d) ** 2 + 0.75;
    if (t < 2.5 / d) return n * (t - 2.25 / d) ** 2 + 0.9375;
    return n * (t - 2.625 / d) ** 2 + 0.984375;
  },
};

/** A seeded random source, so every visit draws the same film. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}


/** Through a list of moments `[when, …values]`, softly from each to the next: the value at `which` for the moment p. */
export const through = (keys: readonly (readonly number[])[], p: number, which = 1) => {
  const n = keys.findIndex(([when]) => when! > p);
  if (n === 0) return keys[0]![which]!;
  if (n < 0) return keys.at(-1)![which]!;
  const [a, b] = [keys[n - 1]!, keys[n]!];
  return lerp(a[which]!, b[which]!, ease.inOut(win(a[0]!, b[0]!, p)));
};

/**
 * A film's time (beats) as its stops: 0 is the opening, 1 the first stop … n the last, n + 1 the end. Stop k runs from
 * k to k + 1, however long its beats are, so a scene's staging is written in stops.
 */
export const stopClock = (starts: readonly number[], end: number) => (t: number) => {
  if (t < starts[0]!) return t / starts[0]!;
  for (let i = 0; i < starts.length; i++) {
    const [a, b] = [starts[i]!, starts[i + 1] ?? end];
    if (t < b) return i + 1 + (t - a) / (b - a);
  }
  return starts.length + 1;
};
