/**
 * The film's grade, laid over the finished frame: a gentle vignette (by night only: a bright desk by day has none) and
 * a fine, moving grain. One full-screen
 * triangle, no extra render target, so it costs almost nothing on a phone.
 */
import { BufferAttribute, BufferGeometry, Mesh, OrthographicCamera, Scene, ShaderMaterial, type WebGLRenderer } from 'three';

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const FRAGMENT = /* glsl */ `
uniform float time;
uniform float aspect;
uniform float grain;
uniform float vignette;
varying vec2 vUv;
float noise(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233)) + time * 7.13) * 43758.5453);
}
void main() {
  vec2 d = (vUv - 0.5) * vec2(aspect, 1.0);
  float v = smoothstep(0.42, 1.05, length(d) / max(1.0, aspect * 0.72)) * vignette;
  float n = (noise(gl_FragCoord.xy) - 0.5) * grain;
  float g = abs(n);
  float a = clamp(v + g, 0.0, 1.0);
  gl_FragColor = vec4(vec3(n > 0.0 ? g / max(a, 1e-3) : 0.0), a);
}`;

export class Grade {
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { time: { value: 0 }, aspect: { value: 1 }, grain: { value: 0.06 }, vignette: { value: 0.62 } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  private readonly geometry = new BufferGeometry();
  /** A bright desk by day: no vignette, a lighter grain. */
  day = false;

  constructor() {
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const quad = new Mesh(this.geometry, this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** Lays the grade over what `renderer` has drawn. A still frame gets no grain: it would only look like dirt. */
  draw(renderer: WebGLRenderer, aspect: number, clock: number, still: boolean) {
    const u = this.material.uniforms;
    u.time!.value = clock % 100;
    u.aspect!.value = aspect;
    u.grain!.value = still ? 0 : this.day ? 0.03 : 0.055;
    u.vignette!.value = this.day ? 0 : 0.62;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = auto;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
