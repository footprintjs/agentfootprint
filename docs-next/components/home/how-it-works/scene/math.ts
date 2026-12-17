/** The small sums every part of the film uses. Each moment of the film is a pure function of the cursor `p`. */

export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** 0 before `a`, 1 after `b`, a straight ramp between. */
export const win = (a: number, b: number, p: number) => clamp((p - a) / (b - a));

/** Up from `a` to `b`, held, then down from `c` to `d`. */
export const span = (a: number, b: number, c: number, d: number, p: number) => win(a, b, p) * (1 - win(c, d, p));

export const ease = {
  inOut: (k: number) => k * k * (3 - 2 * k),
  out: (k: number) => 1 - (1 - k) ** 3,
  in: (k: number) => k * k * k,
  /** Overshoots a little, then settles: things that pop into place. */
  back: (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2),
};

/** A steady number from an index: the same sparkle lands in the same place in every frame. */
export const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * The film's time (beats, timeline.ts) as stops: 0 is the opening, chapter k runs from k to k + 1, the last ends at
 * `starts.length + 1`. Each chapter gets the same room on the cursor however long it scrolls.
 */
export function stopClock(starts: readonly number[], end: number) {
  const marks = [0, ...starts, end];
  return (t: number) => {
    if (t <= 0) return 0;
    for (let k = 0; k < marks.length - 1; k++) {
      const [a, b] = [marks[k]!, marks[k + 1]!];
      if (t < b) return k + (t - a) / (b - a);
    }
    return marks.length - 1;
  };
}

/** Reads a keyed list `[[p, …values]]` at `p`, easing between keys. */
export function through(keys: readonly (readonly number[])[], p: number, column: number): number {
  const first = keys[0]!;
  if (p <= first[0]!) return first[column]!;
  for (let k = 1; k < keys.length; k++) {
    const [a, b] = [keys[k - 1]!, keys[k]!];
    if (p < b[0]!) return lerp(a[column]!, b[column]!, ease.inOut(win(a[0]!, b[0]!, p)));
  }
  return keys.at(-1)![column]!;
}
