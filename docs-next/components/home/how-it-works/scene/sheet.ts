/**
 * Ported from the vizfootprint site's journey modules (src/home/journey/screens.ts): a sheet is a flat card printed with
 * a 2D pen, in the scene's own units, so a card of words costs one texture. `say` gained a width to cut to, with an
 * ellipsis, and `box` an optional dashed outline: the model's words are drawn dashed.
 */
import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { INK } from './kit';

export const FONT = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
export const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const PX = 96; // dots to one of the scene's units

export type Pen = CanvasRenderingContext2D;
export type Sheet = Mesh<PlaneGeometry, MeshBasicMaterial>;

/** A card `w` by `h` units, drawn once. `soft` keeps half-clear pixels (a dashed card's see-through fill). */
export const sheet = (w: number, h: number, draw: (pen: Pen) => void, soft = false): Sheet => {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * PX);
  canvas.height = Math.ceil(h * PX);
  const pen = canvas.getContext('2d')!;
  pen.scale(PX, PX);
  pen.textBaseline = 'middle';
  draw(pen);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map, transparent: true, alphaTest: soft ? 0.02 : 0.5, depthWrite: !soft, toneMapped: false }));
};
/** Frees a sheet's texture and shape. */
export const drop = (one: Sheet) => {
  one.material.map?.dispose();
  one.material.dispose();
  one.geometry.dispose();
};
export const box = (pen: Pen, x: number, y: number, w: number, h: number, colour: string | null, r = 0.2, dashed?: string) => {
  pen.beginPath();
  pen.roundRect(x, y, w, h, r);
  if (colour) {
    pen.fillStyle = colour;
    pen.fill();
  }
  if (dashed) {
    pen.save();
    pen.strokeStyle = dashed;
    pen.lineWidth = 0.045;
    pen.setLineDash([0.16, 0.1]);
    pen.stroke();
    pen.restore();
  }
};
export const dot = (pen: Pen, x: number, y: number, r: number, colour: string) => box(pen, x - r, y - r, r * 2, r * 2, colour, r);
/** How wide words are, in units. */
export const wide = (pen: Pen, words: string, high: number, weight = 700, face = FONT) => {
  pen.save();
  pen.font = `${weight} ${high * PX}px ${face}`;
  const w = pen.measureText(words).width / PX;
  pen.restore();
  return w;
};
/** Words at a place, cut with an ellipsis to `most` units when they are longer. Returns how wide they came out. */
export const say = (pen: Pen, words: string, x: number, y: number, high: number, colour = INK, weight = 700, most?: number, { face = FONT, align = 'left' as CanvasTextAlign, italic = false } = {}) => {
  // set at its real size: letters of half a dot are spaced badly
  pen.save();
  pen.scale(1 / PX, 1 / PX);
  pen.fillStyle = colour;
  pen.textAlign = align;
  pen.font = `${italic ? 'italic ' : ''}${weight} ${high * PX}px ${face}`;
  let text = words;
  if (most !== undefined && pen.measureText(text).width > most * PX) {
    while (text.length > 1 && pen.measureText(`${text}…`).width > most * PX) text = text.slice(0, -1);
    text = `${text.trimEnd()}…`;
  }
  pen.fillText(text, x * PX, y * PX);
  const w = pen.measureText(text).width / PX;
  pen.restore();
  return w;
};
