/**
 * Ported from the vizfootprint site's road modules (src/home/road/models.ts): the helpers every clay model there is built
 * with — clay, put, solid, box, ball, tube and words. Only the helpers came across; the road's own models did not.
 */
import { CatmullRomCurve3, Mesh, SphereGeometry, TubeGeometry, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';
import { INK, SoftBox, paint, print, type Print } from './kit';

export type V = readonly [number, number, number];
export const clay = (colour: string, more = {}) => paint(colour, { roughness: 0.82, ...more });
export const put = <T extends Object3D>(to: Object3D, what: T, [x, y, z]: V): T => {
  what.position.set(x, y, z);
  to.add(what);
  return what;
};
export const solid = (to: Object3D, shape: BufferGeometry, material: Material, at: V) => {
  const mesh = put(to, new Mesh(shape, material), at);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};
export const box = (to: Object3D, [w, h, d]: V, material: Material, at: V, round = 0.12) => put(to, new SoftBox(material, round).size(w, h, d), at);
export const ball = (to: Object3D, r: number, material: Material, at: V) => solid(to, new SphereGeometry(r, 24, 18), material, at);
export const tube = (to: Object3D, points: readonly V[], r: number, material: Material, bend = 0.2) => solid(to, new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, 'catmullrom', bend), 48, r, 10), material, [0, 0, 0]);
export const words = (to: Object3D, text: string, high: number, at: V, color = INK, left = false): Print => put(to, print(text, high, { color, left }), at);
