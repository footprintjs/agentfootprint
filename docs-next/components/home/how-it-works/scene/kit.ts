/** Ported from the vizfootprint site's journey modules (src/home/journey/kit.ts): the few things the clay scene is made of — soft boxes, printed words, and time. */
import { CanvasTexture, Color, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, type BufferAttribute, type ColorRepresentation, type Material } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { clamp, ease, lerp, win } from './math';

export { clamp, ease, lerp, win };
export const INK = '#18181b';
export const YELLOW = '#ffc700';

/** 0 to 1 between two times, with a soft start and end. */
export const soft = (a: number, b: number, t: number) => ease.inOut(win(a, b, t));
/** 1 between two times, with soft edges. */
export const during = (a: number, b: number, t: number, edge = 0.3) => soft(a, a + edge, t) * (1 - soft(b - edge, b, t));
/** Out of nothing, with a little too much first. */
export const pop = (a: number, t: number, took = 0.5) => (t <= a ? 0 : ease.back(win(a, a + took, t)));
/** A knock at a time, dying away. */
export const ring = (at: number, t: number, speed = 16, fade = 5) => (t < at ? 0 : Math.sin((t - at) * speed) * Math.exp(-(t - at) * fade));

export const paint = (color: ColorRepresentation, more: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) => new MeshStandardMaterial({ color, roughness: 0.72, metalness: 0, ...more });

/** A box whose corners stay round at any size. */
export class SoftBox extends Mesh<RoundedBoxGeometry, Material> {
  private readonly signs: Int8Array;
  private last = '';

  constructor(material: Material, private readonly radius = 0.12) {
    super(new RoundedBoxGeometry(1, 1, 1, 3, 0.2), material);
    const { array } = this.geometry.getAttribute('position');
    this.signs = Int8Array.from(array, Math.sign);
    this.castShadow = this.receiveShadow = true;
    this.frustumCulled = false;
  }

  size(w: number, h: number, d: number): this {
    const key = `${w.toFixed(4)},${h.toFixed(4)},${d.toFixed(4)}`;
    if (key === this.last) return this;
    this.last = key;
    const r = Math.min(this.radius, w / 2, h / 2, d / 2);
    const half = [w / 2 - r, h / 2 - r, d / 2 - r];
    const at = this.geometry.getAttribute('position') as BufferAttribute;
    const normal = this.geometry.getAttribute('normal');
    for (let i = 0; i < this.signs.length; i++) at.array[i] = this.signs[i]! * half[i % 3]! + normal.array[i]! * r;
    at.needsUpdate = true;
    return this;
  }
}

const FONT = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

export interface Print extends Mesh<PlaneGeometry, MeshBasicMaterial> {
  wide: number;
}
/** Words printed on a plane. `high` is the size of the type in the film's own units. */
export function print(text: string, high: number, { color = INK, weight = 700, left = false } = {}): Print {
  const px = 72;
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d')!;
  const font = `${weight} ${px}px ${FONT}`;
  pen.font = font;
  canvas.width = Math.ceil(pen.measureText(text).width) + 8;
  canvas.height = Math.ceil(px * 1.35);
  pen.font = font;
  pen.fillStyle = color;
  pen.textBaseline = 'middle';
  pen.fillText(text, 4, canvas.height / 2);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const k = high / px;
  const wide = canvas.width * k;
  const plane = new PlaneGeometry(wide, canvas.height * k);
  if (left) plane.translate(wide / 2, 0, 0);
  const mesh = new Mesh(plane, new MeshBasicMaterial({ map, transparent: true, toneMapped: false, depthWrite: false })) as unknown as Print;
  mesh.wide = wide;
  return mesh;
}
/** Fades a print, and leaves it out when it is gone. */
export function show(mesh: Print, much: number) {
  mesh.visible = much > 0.01;
  mesh.material.opacity = clamp(much);
}

export const mixColour = (from: string, to: string, f: number) => new Color(from).lerp(new Color(to), f);
