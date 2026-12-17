/** Wood grain, drawn once on canvas: the table, the brain's plinth, the barometer's stand and the record's foot. */
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { hash } from '../motion/math';

/** Dark walnut grain, `x` by `y` repeats over the surface it covers. */
export function woodTexture(x = 2, y = 1): CanvasTexture {
  const [w, h] = [1024, 512];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#4a2d1a';
  pen.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const at = hash(i) * h;
    const wobble = 4 + hash(i + 9) * 14;
    pen.strokeStyle = hash(i + 3) > 0.5 ? `rgba(30, 16, 8, ${0.12 + hash(i + 5) * 0.25})` : `rgba(140, 92, 52, ${0.06 + hash(i + 7) * 0.14})`;
    pen.lineWidth = 0.6 + hash(i + 11) * 2.6;
    pen.beginPath();
    for (let px = 0; px <= w; px += 16) pen.lineTo(px, at + Math.sin(px / (90 + hash(i + 2) * 160) + i) * wobble);
    pen.stroke();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(x, y);
  texture.anisotropy = 8;
  return texture;
}
