/** Wood grain, drawn once on canvas: the table, a tool's box and the record's foot. */
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { hash } from '../motion/math';

/** The two woods: dark walnut (a study at night) and pale oak (a desk by day). */
const WOODS = {
  walnut: { base: '#4a2d1a', dark: [30, 16, 8], light: [140, 92, 52], much: 1 },
  oak: { base: '#d8bf98', dark: [150, 112, 70], light: [246, 232, 206], much: 0.75 },
} as const;
export type Wood = keyof typeof WOODS;

/** Wood grain, `x` by `y` repeats over the surface it covers. */
export function woodTexture(x = 2, y = 1, wood: Wood = 'walnut'): CanvasTexture {
  const { base, dark, light, much } = WOODS[wood];
  const [w, h] = [1024, 512];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = base;
  pen.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const at = hash(i) * h;
    const wobble = 4 + hash(i + 9) * 14;
    pen.strokeStyle = hash(i + 3) > 0.5 ? `rgba(${dark.join(',')}, ${(0.12 + hash(i + 5) * 0.25) * much})` : `rgba(${light.join(',')}, ${(0.06 + hash(i + 7) * 0.14) * much})`;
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
