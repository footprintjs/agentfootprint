/**
 * Words drawn on canvas, sized in the scene's own units. Every card, bubble and line of the record is a canvas the
 * size of its plane at `PX` pixels a unit, so text stays sharp at any screen's pixel ratio.
 */
import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';

const SANS = '-apple-system, "Segoe UI", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif';
export const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
/** Canvas pixels per scene unit, and the widest canvas a card may have. */
const PX = 420;
const MOST = 2048;

export type Pen = CanvasRenderingContext2D;

export interface Paint {
  readonly align?: CanvasTextAlign;
  readonly face?: string;
  /** Wider than this, the words shrink to fit. */
  readonly max?: number;
  readonly italic?: boolean;
}

/** Each pen's pixels per unit: text is set in whole pixels, never at a fraction of one. */
const SCALE = new WeakMap<Pen, number>();
let ruler: Pen | null = null;
const rule = () => (ruler ??= document.createElement('canvas').getContext('2d')!);
const fontOf = (size: number, weight: number, face = SANS, italic = false) => `${italic ? 'italic ' : ''}${weight} ${size}px ${face}`;

/** How wide `text` is, in scene units. */
export function wide(text: string, size: number, weight = 600, face = SANS): number {
  const pen = rule();
  pen.font = fontOf(100, weight, face);
  return (pen.measureText(text).width / 100) * size;
}

/** Writes `text` with its baseline's middle at (x, y). Hands back how wide it came out. */
export function say(pen: Pen, text: string, x: number, y: number, size: number, color: string, weight = 600, o: Paint = {}): number {
  const natural = wide(text, size, weight, o.face);
  const fitted = o.max && natural > o.max ? (size * o.max) / natural : size;
  const k = SCALE.get(pen) ?? 1;
  pen.save();
  pen.scale(1 / k, 1 / k);
  pen.font = fontOf(fitted * k, weight, o.face, o.italic);
  pen.fillStyle = color;
  pen.textAlign = o.align ?? 'left';
  pen.textBaseline = 'middle';
  pen.fillText(text, x * k, y * k);
  pen.restore();
  return Math.min(natural, o.max ?? natural);
}

/** Breaks `text` into lines no wider than `max`. */
export function wrap(text: string, size: number, weight: number, max: number, face = SANS): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && wide(next, size, weight, face) > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** Cuts `text` to `most` characters with an ellipsis. */
export const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

/** A rounded box: filled, outlined, or both; dashed when `dash` is given. */
export function panel(pen: Pen, x: number, y: number, w: number, h: number, r: number, fill: string | null, stroke?: string, line = 0.012, dash?: number) {
  pen.beginPath();
  pen.roundRect(x, y, w, h, r);
  if (fill) {
    pen.fillStyle = fill;
    pen.fill();
  }
  if (stroke) {
    pen.setLineDash(dash ? [dash, dash * 0.7] : []);
    pen.strokeStyle = stroke;
    pen.lineWidth = line;
    pen.stroke();
    pen.setLineDash([]);
  }
}

/** A canvas `w` × `h` scene units big, drawn once by `draw` in scene units. */
export function sheet(w: number, h: number, draw: (pen: Pen) => void): CanvasTexture {
  const scale = Math.min(PX, MOST / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.ceil(w * scale));
  canvas.height = Math.max(2, Math.ceil(h * scale));
  const pen = canvas.getContext('2d')!;
  pen.scale(canvas.width / w, canvas.height / h);
  SCALE.set(pen, canvas.width / w);
  draw(pen);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  return texture;
}

/** A canvas drawn again whenever what it shows changes: the laptop's screen. */
export class Easel {
  readonly texture: CanvasTexture;
  private readonly pen: Pen;

  constructor(
    readonly w: number,
    readonly h: number,
    px: number,
  ) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w * px);
    canvas.height = Math.ceil(h * px);
    this.pen = canvas.getContext('2d')!;
    this.pen.scale(canvas.width / w, canvas.height / h);
    SCALE.set(this.pen, canvas.width / w);
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 4;
  }

  paint(draw: (pen: Pen) => void) {
    this.pen.clearRect(0, 0, this.w, this.h);
    draw(this.pen);
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.texture.dispose();
  }
}
