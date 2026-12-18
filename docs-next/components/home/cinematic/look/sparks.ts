/**
 * Points of light: the bar of light leaving the screen, the motes the set rises from. Each
 * frame says where every spark is; nothing is carried from one frame to the next, so the film can run backwards. By
 * night a spark adds light; by day (`day`) it is laid on as colour, so it still shows on a bright desk.
 */
import { AdditiveBlending, NormalBlending, BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial, type Vector3 } from 'three';

const VERTEX = /* glsl */ `
attribute float size;
attribute float alpha;
attribute vec3 tint;
uniform float scale;
varying float vAlpha;
varying vec3 vTint;
void main() {
  vec4 at = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * at;
  gl_PointSize = size * scale / max(0.05, -at.z);
  vAlpha = alpha;
  vTint = tint;
}`;
const FRAGMENT = /* glsl */ `
uniform float day;
varying float vAlpha;
varying vec3 vTint;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  /* the halo fades to nothing at the point's edge: else a big spark shows its square */
  if (d >= 1.0) discard;
  float core = exp(-d * d * 7.0);
  float halo = exp(-d * d * 1.6) * 0.35 * (1.0 - smoothstep(0.6, 1.0, d));
  if (day > 0.5) gl_FragColor = vec4(vTint, clamp((core * 1.2 + halo) * vAlpha, 0.0, 1.0));
  else gl_FragColor = vec4(vTint * (core + halo) * vAlpha, 1.0);
}`;

export class Sparks extends Points<BufferGeometry, ShaderMaterial> {
  private used = 0;
  private readonly tint = new Color();

  constructor(readonly most: number) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(most * 3), 3));
    geometry.setAttribute('size', new BufferAttribute(new Float32Array(most), 1));
    geometry.setAttribute('alpha', new BufferAttribute(new Float32Array(most), 1));
    geometry.setAttribute('tint', new BufferAttribute(new Float32Array(most * 3), 3));
    super(
      geometry,
      new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { scale: { value: 400 }, day: { value: 0 } }, transparent: true, depthWrite: false, blending: AdditiveBlending }),
    );
    this.frustumCulled = false;
    this.renderOrder = 30;
  }

  /** How big one unit of size is on screen: set when the screen changes. */
  set pixels(value: number) {
    this.material.uniforms.scale!.value = value;
  }

  /** By day a spark is laid on as colour (a bright desk would hide added light). */
  set day(day: boolean) {
    this.material.uniforms.day!.value = day ? 1 : 0;
    this.material.blending = day ? NormalBlending : AdditiveBlending;
    this.material.needsUpdate = true;
  }

  /** Starts a frame: no spark is lit until `light` lights it. */
  begin() {
    this.used = 0;
  }

  light(at: Vector3, size: number, alpha: number, color: string) {
    if (this.used >= this.most || alpha <= 0.002) return;
    const i = this.used++;
    const g = this.geometry.attributes;
    (g.position as BufferAttribute).setXYZ(i, at.x, at.y, at.z);
    (g.size as BufferAttribute).setX(i, size);
    (g.alpha as BufferAttribute).setX(i, Math.min(1, alpha));
    this.tint.set(color);
    (g.tint as BufferAttribute).setXYZ(i, this.tint.r, this.tint.g, this.tint.b);
  }

  /** Ends a frame: only the sparks lit this frame are drawn. */
  end() {
    for (const name of ['position', 'size', 'alpha', 'tint']) (this.geometry.attributes[name] as BufferAttribute).needsUpdate = true;
    this.geometry.setDrawRange(0, this.used);
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
