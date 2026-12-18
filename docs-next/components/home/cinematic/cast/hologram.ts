/**
 * The model, as a hologram: a brain's outline drawn in light, floating over a small dark base. A few thousand glowing
 * points lie on the brain's surface (fewer on a phone), a few brighter nodes among them, joined by thin faint lines like
 * a network; two faint dotted orbits turn round it, and its name glows across its middle. Nothing is solid: you see
 * through it. While the model works, pulses of light run along the lines and the points twinkle; while it waits it
 * breathes slowly. It reads what it is brought and answers; it never holds a pen.
 *
 * Points and lines are drawn by two small shaders: by night added as light; by day (`setDay`) laid on as a deeper
 * cyan-blue ink, since added light would vanish on a bright desk. Every buffer and material is made through
 * `Materials`, so it is freed with the rest.
 */
import {
  AdditiveBlending,
  NormalBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LineSegments,
  Points,
  SRGBColorSpace,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import type { Materials } from '../look/materials';
import { hash } from '../motion/math';

/** The brain's size against the old brain's model space, and where its middle floats over the base. */
const SCALE = 0.5;
const LIFT = 0.5;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * A point of one hemisphere: a direction on the unit sphere bent into a brain's outline (a flat inner face, a domed
 * top, the temporal lobe hanging at the front, the occipital lobe narrowing behind, the lateral fissure's notch).
 * x out from the midline, y up, z to the front.
 */
function hemisphere(x: number, y: number, z: number, side: 1 | -1): [number, number, number] {
  let px = x * (x < 0 ? 0.12 : 0.5);
  let py = y * (y < 0 ? 0.3 : 0.46) + 0.04 * Math.cos(z * 1.3);
  let pz = z * 0.7;
  const temporal = Math.exp(-(((z - 0.15) / 0.34) ** 2)) * smooth(-0.1, 0.6, x) * smooth(0.2, -0.7, y);
  py -= 0.15 * temporal;
  px += 0.05 * temporal;
  py -= 0.07 * smooth(0.45, 1, z) * (y < 0 ? 1 : 0.2);
  py += 0.03 * smooth(-0.3, -0.9, z) * (y > 0 ? 1 : 0);
  px *= 1 - 0.22 * smooth(-0.45, -1, z);
  const notch = smooth(0.15, 0.38, px) * smooth(-0.38, -0.1, pz) * smooth(0.52, 0.3, pz) * Math.exp(-(((py + 0.05 + 0.36 * (pz - 0.12)) / 0.03) ** 2));
  const r = Math.hypot(px, py, pz) || 1;
  [px, py, pz] = [px - (px / r) * 0.04 * notch, py - (py / r) * 0.04 * notch, pz - (pz / r) * 0.04 * notch];
  return [(px + 0.13) * side, py, pz];
}

/** An even direction on the unit sphere from two numbers in 0..1. */
const direction = (u: number, v: number): [number, number, number] => {
  const y = 2 * u - 1;
  const r = Math.sqrt(1 - y * y);
  return [r * Math.cos(2 * Math.PI * v), y, r * Math.sin(2 * Math.PI * v)];
};

/** The brain's points: the two hemispheres (their flat inner faces thinned), the cerebellum, a short stem. */
function brainPoints(count: number): Vector3[] {
  const out: Vector3[] = [];
  let i = 0;
  while (out.length < count) {
    i++;
    const [x, y, z] = direction(hash(i * 1.37), hash(i * 2.71 + 5));
    const pick = hash(i * 3.19 + 11);
    if (pick < 0.86) {
      /* the inner faces are squeezed flat: keep a few of their points, or the midline glows like a sheet */
      if (x < 0 && hash(i * 5.3) > 0.18) continue;
      const [px, py, pz] = hemisphere(x, y, z, hash(i * 7.7) < 0.5 ? 1 : -1);
      out.push(new Vector3(px, py, pz));
    } else if (pick < 0.97) {
      const side = hash(i * 8.1) < 0.5 ? 1 : -1;
      const p = new Vector3(x * 0.2, y * 0.12, z * 0.17).applyAxisAngle(new Vector3(1, 0, 0), -0.3);
      out.push(p.add(new Vector3(side * 0.17, -0.2, -0.43)));
    } else {
      const a = 2 * Math.PI * hash(i * 9.3);
      const t = hash(i * 4.4);
      const p = new Vector3(Math.cos(a) * (0.07 - 0.02 * t), -0.16 * (2 * t - 1), Math.sin(a) * (0.07 - 0.02 * t)).applyAxisAngle(new Vector3(1, 0, 0), 0.3);
      out.push(p.add(new Vector3(0, -0.27, -0.14)));
    }
  }
  return out.map((p) => p.multiplyScalar(SCALE));
}

/** Joins each node to its nearest two, once, when they are close: the network's lines. */
function network(nodes: readonly Vector3[], most: number): [Vector3, Vector3][] {
  const pairs = new Set<string>();
  const out: [Vector3, Vector3][] = [];
  nodes.forEach((a, i) => {
    const near = nodes
      .map((b, j) => [j, a.distanceToSquared(b)] as const)
      .filter(([j, d]) => j !== i && d < most * most)
      .sort((p, q) => p[1] - q[1])
      .slice(0, 2);
    for (const [j] of near) {
      const key = i < j ? `${i}:${j}` : `${j}:${i}`;
      if (pairs.has(key)) continue;
      pairs.add(key);
      out.push([a, nodes[j]!]);
    }
  });
  return out;
}

const POINT_VERTEX = /* glsl */ `
attribute float size;
attribute float seed;
attribute float bright;
uniform float scale;
uniform float time;
uniform float work;
uniform float alpha;
varying float vAlpha;
varying float vBright;
void main() {
  vec4 at = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * at;
  float twinkle = 0.5 + 0.5 * sin(time * (2.5 + seed * 6.0) + seed * 40.0);
  float breathe = 0.78 + 0.22 * sin(time * 1.15 + seed * 0.6);
  float glow = mix(breathe, 0.55 + 0.9 * twinkle, work);
  vAlpha = alpha * glow * (0.75 + 0.5 * bright);
  vBright = bright;
  gl_PointSize = size * scale / max(0.05, -at.z) * (1.0 + 0.4 * work * twinkle * bright);
}`;
const POINT_FRAGMENT = /* glsl */ `
uniform vec3 core;
uniform vec3 halo;
uniform float day;
varying float vAlpha;
varying float vBright;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float c = exp(-d * d * 6.0) * 1.5;
  float h = exp(-d * d * 1.8) * (0.35 + 0.35 * vBright);
  /* by day: ink laid on, deepest at the core */
  if (day > 0.5) gl_FragColor = vec4(mix(halo, core, clamp(c, 0.0, 1.0)), clamp((c + h * 0.8) * vAlpha * 0.85, 0.0, 1.0));
  else gl_FragColor = vec4((core * c + halo * h) * vAlpha, 1.0);
}`;
const LINE_VERTEX = /* glsl */ `
attribute float along;
attribute float seed;
varying float vWave;
varying float vSeed;
void main() {
  /* where the line lies on a slanted axis through the brain: waves of signal sweep along it, front to back */
  vWave = dot(position, vec3(0.35, 0.55, -1.1)) * 9.0 + along * 0.6;
  vSeed = seed;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const LINE_FRAGMENT = /* glsl */ `
uniform float time;
uniform float work;
uniform float alpha;
uniform vec3 line;
uniform vec3 pulse;
uniform float day;
varying float vWave;
varying float vSeed;
void main() {
  float breathe = 0.8 + 0.2 * sin(time * 1.15);
  /* a few lines carry each wave, chosen afresh as the waves pass */
  float wave = time * 4.5 - vWave;
  float lit = step(fract(vSeed * 7.31 + floor(wave / 6.2832) * 0.618), 0.45);
  float p = pow(0.5 + 0.5 * sin(wave), 14.0) * lit * work;
  if (day > 0.5) gl_FragColor = vec4(mix(line, pulse, clamp(p, 0.0, 1.0)), clamp((0.38 * breathe + p * 0.9) * alpha, 0.0, 1.0));
  else gl_FragColor = vec4((line * 0.42 * breathe + pulse * p * 1.8) * alpha, 1.0);
}`;

/** Night's colours (light) and day's (ink): the points' core and halo, the lines and their pulses. */
const TONES = {
  night: { core: '#e4f6ff', halo: '#36c8ff', line: '#5fd2ff', pulse: '#f2fbff' },
  day: { core: '#0a3f8c', halo: '#1a8ad6', line: '#2b7fc9', pulse: '#0a3f8c' },
} as const;

/** The name across its middle: in light by night, in deep blue ink by day. */
function nameTexture(name: string, day = false): CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [512, 256];
  const pen = canvas.getContext('2d')!;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.font = '800 150px -apple-system, "Segoe UI", system-ui, Roboto, "Helvetica Neue", Arial, sans-serif';
  const layers = day
    ? ([
        [18, 'rgba(60, 160, 230, 0.55)'],
        [0, 'rgba(10, 63, 140, 1)'],
      ] as const)
    : ([
        [34, 'rgba(80, 200, 255, 0.9)'],
        [12, 'rgba(160, 230, 255, 1)'],
        [0, 'rgba(240, 252, 255, 1)'],
      ] as const);
  for (const [blur, color] of layers) {
    pen.shadowColor = color;
    pen.shadowBlur = blur;
    pen.fillStyle = color;
    pen.fillText(name, 256, 134);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export class Hologram extends Group {
  private readonly cloud = new Group();
  private readonly orbits = new Group();
  private readonly points: ShaderMaterial;
  private readonly lines: ShaderMaterial;
  private readonly plate: SpriteMaterial;
  private readonly beam: ShaderMaterial;
  private readonly haze: Sprite;
  private readonly names: readonly [CanvasTexture, CanvasTexture];
  private day = false;

  /** `name` glows across its middle; `detail` thins the points on a phone. */
  constructor(kit: Materials, name: string, detail = 1) {
    super();
    /* the base: a small dark puck with a lit emitter ring on top */
    const dark = kit.skin('#0d1017', { metalness: 0.7, roughness: 0.35, clearcoat: 0.6 });
    kit.part(this, new CylinderGeometry(0.13, 0.155, 0.045, 48), dark, [0, 0.0225, 0]);
    kit.part(this, new CylinderGeometry(0.095, 0.095, 0.006, 48), kit.skin('#0a0d14', { emissive: '#3fc6ff', emissiveIntensity: 0.45, roughness: 0.3 }), [0, 0.047, 0]).castShadow = false;

    /* a faint cone of light from the base up to the brain */
    this.beam = kit.keep(
      new ShaderMaterial({
        uniforms: { alpha: { value: 1 }, day: { value: 0 } },
        vertexShader: 'varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader:
          'uniform float alpha; uniform float day; varying float vY; void main(){ float a = 0.12 * (1.0 - vY) * alpha; gl_FragColor = day > 0.5 ? vec4(0.1, 0.5, 0.85, a * 1.3) : vec4(vec3(0.25, 0.7, 1.0) * a, 1.0); }',
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
      }),
    );
    const cone = kit.part(this, new CylinderGeometry(0.28, 0.09, LIFT - 0.06, 40, 1, true), this.beam, [0, 0.05 + (LIFT - 0.06) / 2, 0]);
    cone.castShadow = cone.receiveShadow = false;

    /* a faint cyan haze round the brain, so it reads as light standing in the air */
    this.haze = kit.glow('#3fc6ff', 1.0, 0.16);
    this.haze.position.y = LIFT;
    this.haze.renderOrder = 10;
    this.add(this.haze);

    this.cloud.position.y = LIFT;
    this.add(this.cloud, this.orbits);
    this.orbits.position.y = LIFT;

    const glow = { transparent: true, depthWrite: false, blending: AdditiveBlending } as const;
    this.points = kit.keep(
      new ShaderMaterial({
        ...glow,
        vertexShader: POINT_VERTEX,
        fragmentShader: POINT_FRAGMENT,
        uniforms: { scale: { value: 800 }, time: { value: 0 }, work: { value: 0 }, alpha: { value: 1 }, day: { value: 0 }, core: { value: new Color(TONES.night.core) }, halo: { value: new Color(TONES.night.halo) } },
      }),
    );
    this.lines = kit.keep(
      new ShaderMaterial({
        ...glow,
        vertexShader: LINE_VERTEX,
        fragmentShader: LINE_FRAGMENT,
        uniforms: { time: { value: 0 }, work: { value: 0 }, alpha: { value: 1 }, day: { value: 0 }, line: { value: new Color(TONES.night.line) }, pulse: { value: new Color(TONES.night.pulse) } },
      }),
    );

    /* the cloud: every point, a few bright nodes among them */
    const all = brainPoints(Math.round(3000 * detail));
    const cloud = kit.keep(new BufferGeometry().setFromPoints(all));
    const size = new Float32Array(all.length);
    const seed = new Float32Array(all.length);
    const bright = new Float32Array(all.length);
    all.forEach((_, i) => {
      const lit = hash(i * 13.1 + 2) < 0.06;
      size[i] = lit ? 0.042 : 0.017 + 0.008 * hash(i * 3.3);
      seed[i] = hash(i * 17.9);
      bright[i] = lit ? 1 : 0;
    });
    cloud.setAttribute('size', new BufferAttribute(size, 1));
    cloud.setAttribute('seed', new BufferAttribute(seed, 1));
    cloud.setAttribute('bright', new BufferAttribute(bright, 1));
    const dots = new Points(cloud, this.points);
    dots.frustumCulled = false;
    dots.renderOrder = 12;
    this.cloud.add(dots);

    /* the network: every fourth point is a node, joined to its nearest */
    const pairs = network(all.filter((_, i) => i % 4 === 0), 0.12);
    const ends = new Float32Array(pairs.length * 6);
    const along = new Float32Array(pairs.length * 2);
    const lineSeed = new Float32Array(pairs.length * 2);
    pairs.forEach(([a, b], i) => {
      ends.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
      along.set([0, 1], i * 2);
      const s = hash(i * 5.17 + 1);
      lineSeed.set([s, s], i * 2);
    });
    const web = kit.keep(new BufferGeometry());
    web.setAttribute('position', new BufferAttribute(ends, 3));
    web.setAttribute('along', new BufferAttribute(along, 1));
    web.setAttribute('seed', new BufferAttribute(lineSeed, 1));
    const net = new LineSegments(web, this.lines);
    net.frustumCulled = false;
    net.renderOrder = 11;
    this.cloud.add(net);

    /* two faint dotted orbits, tilted */
    for (const [r, tilt, n] of [
      [0.46, 0.32, 110],
      [0.4, -0.5, 90],
    ] as const) {
      const ring = Array.from({ length: n }, (_, i) => new Vector3(Math.cos((i / n) * Math.PI * 2) * r, 0, Math.sin((i / n) * Math.PI * 2) * r * 0.82));
      const geometry = kit.keep(new BufferGeometry().setFromPoints(ring));
      geometry.setAttribute('size', new BufferAttribute(new Float32Array(n).fill(0.011), 1));
      geometry.setAttribute('seed', new BufferAttribute(Float32Array.from(ring, (_, i) => hash(i * 2.3 + r)), 1));
      geometry.setAttribute('bright', new BufferAttribute(new Float32Array(n), 1));
      const orbit = new Points(geometry, this.points);
      orbit.rotation.set(tilt, 0, tilt * 0.4);
      orbit.frustumCulled = false;
      this.orbits.add(orbit);
    }

    /* its name, glowing across its middle */
    this.names = [kit.keep(nameTexture(name)), kit.keep(nameTexture(name, true))];
    this.plate = kit.keep(new SpriteMaterial({ map: this.names[0], blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
    const plate = new Sprite(this.plate);
    plate.scale.set(0.36, 0.18, 1);
    plate.position.set(0, 0.01, 0);
    plate.renderOrder = 13;
    this.cloud.add(plate);
  }

  /** By night light added to a dark room; by day a deeper cyan-blue laid on a bright desk, its haze off. */
  setDay(day: boolean) {
    if (day === this.day) return;
    this.day = day;
    const tone = TONES[day ? 'day' : 'night'];
    const blending = day ? NormalBlending : AdditiveBlending;
    for (const m of [this.points, this.lines, this.beam]) {
      m.uniforms.day!.value = day ? 1 : 0;
      m.blending = blending;
      m.needsUpdate = true;
    }
    (this.points.uniforms.core!.value as Color).set(tone.core);
    (this.points.uniforms.halo!.value as Color).set(tone.halo);
    (this.lines.uniforms.line!.value as Color).set(tone.line);
    (this.lines.uniforms.pulse!.value as Color).set(tone.pulse);
    this.plate.map = this.names[day ? 1 : 0];
    this.plate.blending = blending;
    this.plate.needsUpdate = true;
    this.haze.visible = !day;
  }

  /** Where what it is handed goes in: its middle, in the room. */
  middle(): Vector3 {
    this.updateMatrixWorld();
    return this.localToWorld(new Vector3(0, LIFT, 0));
  }

  /** Just over its top, in the room: where its words and its thinking show from. */
  top(): Vector3 {
    this.updateMatrixWorld();
    return this.localToWorld(new Vector3(0, LIFT + 0.27, 0));
  }

  /** How big one unit of point size is on screen: set when the screen changes (as the sparks are). */
  set pixels(value: number) {
    this.points.uniforms.scale!.value = value;
  }

  /** `working` sets the pulses running; `dim` turns it down while the check reads the record; `clock` in seconds. */
  draw(working: number, dim: number, clock: number) {
    const alpha = 1 - 0.55 * dim;
    for (const m of [this.points, this.lines]) {
      m.uniforms.time!.value = clock % 1000;
      m.uniforms.work!.value = working;
      m.uniforms.alpha!.value = alpha;
    }
    this.beam.uniforms.alpha!.value = alpha * (0.7 + 0.3 * working);
    this.haze.material.opacity = alpha * (0.13 + 0.03 * Math.sin(clock * 1.15) + 0.1 * working);
    this.plate.opacity = alpha * (0.78 + 0.14 * Math.sin(clock * 1.15) + 0.2 * working);
    this.orbits.rotation.y = clock * 0.18;
    this.cloud.rotation.y = 0.05 * Math.sin(clock * 0.4);
  }
}
