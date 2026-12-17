/** Surfaces drawn once on canvas for the desk objects: a texture from a drawing, and paper's fibre. */
import { CanvasTexture, SRGBColorSpace } from 'three';
import { hash } from '../motion/math';

export type Pen2D = CanvasRenderingContext2D;

/** A `w` × `h` pixel texture, drawn by `draw`. */
export function drawn(w: number, h: number, draw: (pen: Pen2D, w: number, h: number) => void): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const pen = canvas.getContext('2d')!;
  draw(pen, w, h);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Paper fibre: a base colour with soft mottling and specks. */
export function paperGrain(pen: Pen2D, w: number, h: number, base: string, amount = 1) {
  pen.fillStyle = base;
  pen.fillRect(0, 0, w, h);
  for (let i = 0; i < 1400 * amount; i++) {
    const [x, y] = [hash(i * 3.1) * w, hash(i * 7.7) * h];
    const r = 1 + hash(i * 1.3) * 14;
    pen.fillStyle = hash(i * 5.5) > 0.5 ? `rgba(255,255,255,${0.02 + hash(i) * 0.03})` : `rgba(90,60,20,${0.015 + hash(i * 9) * 0.03})`;
    pen.beginPath();
    pen.arc(x, y, r, 0, Math.PI * 2);
    pen.fill();
  }
}

/** The serif engraved letters are cut in: the weather station's compass points, a box's name plate. */
export const SERIF = '"Baskerville", "Times New Roman", serif';
