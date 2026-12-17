/**
 * The footprint's face, drawn as the logo is: crayon yellow, a deeper rim where the crayon pressed harder, and the
 * rows of ones and zeros in white. Drawn once on canvas from the logo's own outline (footprintShape.ts); no picture
 * is downloaded. The canvas spans the logo's box: x 0..WIDE, y 0..1.
 */
import { CanvasTexture, SRGBColorSpace } from 'three';
import { OUTLINES, SOLE_ROWS, WIDE } from './footprintShape';
import { hash } from './math';

/** The logo's outlines as a path on a canvas `w` × `h`, the logo's box filling it. */
export function tracePath(pen: CanvasRenderingContext2D, w: number, h: number, outlines = OUTLINES) {
  pen.beginPath();
  for (const outline of outlines) {
    for (let i = 0; i < outline.length; i += 2) {
      const [x, y] = [(outline[i]! / WIDE) * w, (1 - outline[i + 1]!) * h];
      if (i) pen.lineTo(x, y);
      else pen.moveTo(x, y);
    }
    pen.closePath();
  }
}

/** Where the sole's outline crosses height `y`: its left and right edges there. */
function across(y: number): [number, number] {
  const sole = OUTLINES[0]!;
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = 0; i < sole.length; i += 2) {
    const j = (i + 2) % sole.length;
    const [ax, ay, bx, by] = [sole[i]!, sole[i + 1]!, sole[j]!, sole[j + 1]!];
    if ((ay - y) * (by - y) > 0 || ay === by) continue;
    const x = ax + ((y - ay) / (by - ay)) * (bx - ax);
    [lo, hi] = [Math.min(lo, x), Math.max(hi, x)];
  }
  return [lo, hi];
}

/** The middle of a toe's outline, and how big the toe is. */
function toeMiddle(outline: readonly number[]): [number, number, number] {
  let [x, y, top, bottom] = [0, 0, -Infinity, Infinity];
  for (let i = 0; i < outline.length; i += 2) {
    x += outline[i]!;
    y += outline[i + 1]!;
    top = Math.max(top, outline[i + 1]!);
    bottom = Math.min(bottom, outline[i + 1]!);
  }
  const n = outline.length / 2;
  return [x / n, y / n, top - bottom];
}

export function logoFace(): CanvasTexture {
  const h = 1024;
  const w = Math.round(h * WIDE);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const pen = canvas.getContext('2d')!;
  /* outside the outline: the deeper gold of the wax's edge, which the bevel shows */
  pen.fillStyle = '#d99a06';
  pen.fillRect(0, 0, w, h);
  tracePath(pen, w, h);
  pen.save();
  pen.clip();
  const fill = pen.createLinearGradient(0, 0, w, h);
  fill.addColorStop(0, '#ffdc2e');
  fill.addColorStop(1, '#ffc905');
  pen.fillStyle = fill;
  pen.fillRect(0, 0, w, h);
  /* crayon grain: short strokes, lighter and deeper, all one way */
  for (let i = 0; i < 2600; i++) {
    const [x, y] = [hash(i * 1.7) * w, hash(i * 2.3) * h];
    pen.strokeStyle = hash(i * 3.1) > 0.5 ? `rgba(255, 246, 170, ${0.1 + hash(i) * 0.2})` : `rgba(214, 150, 0, ${0.08 + hash(i * 5) * 0.16})`;
    pen.lineWidth = 1 + hash(i * 7) * 2;
    pen.beginPath();
    pen.moveTo(x, y);
    pen.lineTo(x + 6 + hash(i * 11) * 10, y - 3 - hash(i * 13) * 6);
    pen.stroke();
  }
  /* the rim, where the crayon pressed harder */
  tracePath(pen, w, h);
  pen.lineWidth = 22;
  pen.strokeStyle = 'rgba(226, 158, 0, 0.75)';
  pen.stroke();
  pen.lineWidth = 7;
  pen.strokeStyle = 'rgba(255, 238, 150, 0.55)';
  pen.stroke();
  pen.restore();
  /* the ones and zeros, in the logo's rows */
  pen.fillStyle = '#fffbea';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  for (const [y, digits] of SOLE_ROWS) {
    const [lo, hi] = across(y);
    pen.font = `800 ${Math.round(h * 0.049)}px "Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif`;
    pen.fillText(digits, (((lo + hi) / 2) / WIDE) * w, (1 - y) * h, ((hi - lo) / WIDE) * w * 0.84);
  }
  for (const toe of OUTLINES.slice(1)) {
    const [x, y, size] = toeMiddle(toe);
    pen.font = `800 ${Math.round(h * size * 0.42)}px "Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif`;
    pen.fillText('11', (x / WIDE) * w, (1 - y) * h);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
