/**
 * Ported from the vizfootprint site's floor modules (src/home/floor/land.ts): the same clay world as its How it works
 * floor, on flat ground, at night or by day as the page is — low hills, a pale path in front, and stars at night.
 * Only the colours of the land changed: here it takes the colour of what stands on it on this page's floor.
 */
import { BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, Group, InstancedMesh, Mesh, Object3D, Points, PointsMaterial, SphereGeometry } from 'three';
import { paint, win, ease, lerp } from './kit';
import { rng } from './math';
import { LAND, X } from './script';

const [FROM, TO] = [-46, 52];
/** The land takes the colour of what stands on it (script.ts · LAND). */
const landAt = (x: number) => {
  const n = LAND.findIndex(([at]) => at > x);
  if (n === 0) return new Color(LAND[0][1]);
  if (n < 0) return new Color(LAND.at(-1)![1]);
  const [a, b] = [LAND[n - 1]!, LAND[n]!];
  return new Color(a[1]).lerp(new Color(b[1]), ease.inOut(win(a[0] + 2, b[0] - 2, x)));
};

/** A sheet along x, through these points of z and y, with a colour for each. */
function sheet(edge: readonly (readonly [number, number])[], colour: (x: number, i: number) => Color) {
  const many = 160;
  const [at, paints, faces]: [number[], number[], number[]] = [[], [], []];
  for (let k = 0; k <= many; k++) {
    const x = lerp(FROM, TO, k / many);
    edge.forEach(([z, y], i) => { at.push(x, y, z); paints.push(...colour(x, i).toArray()); });
  }
  const n = edge.length;
  for (let k = 0; k < many; k++) for (let i = 0; i < n - 1; i++) { const a = k * n + i; faces.push(a, a + 1, a + n, a + 1, a + n + 1, a + n); }
  const shape = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(at, 3)).setAttribute('color', new Float32BufferAttribute(paints, 3));
  shape.setIndex(faces);
  shape.computeVertexNormals();
  const mesh = new Mesh(shape, paint('#ffffff', { vertexColors: true, roughness: 0.95 }));
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

export function world() {
  const all = new Group();
  const random = rng(11);
  const [white, night] = [new Color('#fffaf0'), new Color('#1d1446')];
  const LAYERS = [0.35, 0, 0, 0, 0, 0.16, 0.16, 0.34, 0.34, 0.1, 0.1];
  all.add(sheet([[-21, -1.2], [-11, -0.1], [-4, 0], [3.6, 0], [3.95, -0.12], [4.1, -0.42], [4.1, -1.05], [4.1, -1.06], [4.1, -1.75], [4.1, -1.76], [4.1, -14]], (x, i) => landAt(x).lerp(i < 7 && i ? white : night, LAYERS[i]!)));
  // a pale path in front, where the two of them walk
  all.add(sheet([[-0.2, 0], [-0.1, 0.05], [0, 0.065], [1.7, 0.065], [1.8, 0.05], [1.9, 0]], (x) => landAt(x).lerp(white, 0.78)));

  const one = new Object3D();
  // low, so that the boards stand against the stars
  const ROWS = [[-17, 5, 2.1, 34], [-23, 8, 3, 24]] as const;
  const hills = new InstancedMesh(new SphereGeometry(1, 36, 18), paint('#ffffff', { roughness: 1 }), ROWS.reduce((sum, [, , , n]) => sum + n, 0));
  let h = 0;
  for (const [z, wide, tall, n] of ROWS) for (let k = 0; k < n; k++, h++) {
    const x = lerp(FROM - 10, TO + 10, (k + random() * 0.7) / n);
    one.position.set(x, -1.4, z + random() * 4);
    one.scale.set(wide * (0.8 + random() * 0.6), tall * (0.5 + random() * 0.5), 4);
    one.updateMatrix();
    hills.setMatrixAt(h, one.matrix);
    hills.setColorAt(h, new Color('#3a2a94').lerp(landAt(x), x > X.record - 9 && x < X.record + 7 ? 0.04 : 0.2));
  }
  hills.frustumCulled = false;
  all.add(hills);

  const sky = stars(random);
  all.add(sky.all);
  // by day there are no stars
  return { all, draw(x: number, clock: number, dawn: number, day: boolean) { sky.all.visible = !day; if (!day) sky.draw(x, clock, 1 - dawn * 0.55); } };
}

/** A sky full of stars, where the camera looks: many small ones, fewer bright ones, and a few that twinkle. */
function stars(random: () => number) {
  const [all, round] = [new Group(), document.createElement('canvas')];
  round.width = round.height = 32;
  const pen = round.getContext('2d')!;
  const light = pen.createRadialGradient(16, 16, 0, 16, 16, 16);
  light.addColorStop(0, '#ffffff');
  light.addColorStop(0.42, '#ffffff');
  light.addColorStop(1, 'rgb(255 255 255 / 0%)');
  pen.fillStyle = light;
  pen.fillRect(0, 0, 32, 32);
  const map = new CanvasTexture(round);
  const tints = ['#ffffff', '#ffffff', '#d9d0ff', '#ffe9b0', '#bfe3ff'].map((one) => new Color(one));
  const some = (many: number, size: number, opacity: number) => {
    const spots = Array.from({ length: many }, () => [lerp(-84, 84, random()), lerp(-22, 46, random()), -80 - random() * 20]).flat();
    const shape = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(spots, 3));
    shape.setAttribute('color', new Float32BufferAttribute(Array.from({ length: many }, () => tints[Math.floor(random() * tints.length)]!.toArray()).flat(), 3));
    const material = new PointsMaterial({ map, size, opacity, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: false, toneMapped: false, fog: false });
    const points = new Points(shape, material);
    points.frustumCulled = false;
    all.add(points);
    return { material, opacity };
  };
  const steady = [some(3800, 2.2, 0.66), some(1200, 3.6, 0.92)];
  const bright = [some(70, 6.5, 1), some(70, 6.5, 1)];
  return {
    all,
    draw(x: number, clock: number, much: number) {
      all.position.x = x * 0.6;
      steady.forEach(({ material, opacity }) => { material.opacity = opacity * much; });
      bright.forEach(({ material }, i) => { material.opacity = (0.7 + Math.sin(clock * 1.1 + i * 2.4) * 0.3) * much; });
    },
  };
}
