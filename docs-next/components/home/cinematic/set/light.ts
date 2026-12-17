/**
 * The stage's light. Where the bar from the screen lands a pool of light opens on the table with a glowing ring round
 * it, a curtain of light shimmers up from the ring, and the cast jumps in and settles inside it; the ring stays, faint,
 * as the stage's marking. A soft warm pool of light follows the postman, so the eye follows him, while everything else
 * stays lit, a little dimmer.
 */
import { AdditiveBlending, CanvasTexture, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, PointLight, SpotLight, TorusGeometry, type Vector3 } from 'three';
import type { Ellipse } from './place';

const CYAN = '#8fd8ff';

/** A pool of light: brightest in the middle, with the stage's marked rings when `rings`. */
function poolTexture(rings = true): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const pen = canvas.getContext('2d')!;
  const fall = pen.createRadialGradient(256, 256, 0, 256, 256, 256);
  fall.addColorStop(0, 'rgba(255,255,255,0.55)');
  fall.addColorStop(0.6, 'rgba(255,255,255,0.16)');
  fall.addColorStop(0.93, `rgba(255,255,255,${rings ? 0.3 : 0.03})`);
  fall.addColorStop(1, 'rgba(255,255,255,0)');
  pen.fillStyle = fall;
  pen.fillRect(0, 0, 512, 512);
  pen.strokeStyle = 'rgba(255,255,255,0.35)';
  for (const r of rings ? [120, 180, 236] : []) {
    pen.lineWidth = r === 236 ? 3 : 1.2;
    pen.beginPath();
    pen.arc(256, 256, r, 0, Math.PI * 2);
    pen.stroke();
  }
  return new CanvasTexture(canvas);
}

function curtainTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [8, 256];
  const pen = canvas.getContext('2d')!;
  const fade = pen.createLinearGradient(0, 0, 0, 256);
  fade.addColorStop(0, 'rgba(255,255,255,0)');
  fade.addColorStop(1, 'rgba(255,255,255,0.7)');
  pen.fillStyle = fade;
  pen.fillRect(0, 0, 8, 256);
  return new CanvasTexture(canvas);
}

export class Projection extends Group {
  private readonly pool: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly ring: Mesh<TorusGeometry, MeshBasicMaterial>;
  private readonly curtain: Mesh<CylinderGeometry, MeshBasicMaterial>;
  private readonly lamp = new PointLight(CYAN, 0, 7, 1.4);

  /** `pool`: where on the table the stage is, an ellipse. */
  constructor(pool: Ellipse) {
    super();
    this.position.set(pool.x, 0, pool.z);
    /* the pool is an ellipse: a unit circle, stretched along the table */
    this.scale.set(pool.rx, 1, pool.rz);
    const glow = { color: CYAN, transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false } as const;
    this.pool = new Mesh(new PlaneGeometry(2.2, 2.2), new MeshBasicMaterial({ ...glow, map: poolTexture() }));
    this.pool.rotation.x = -Math.PI / 2;
    this.pool.position.y = 0.004;
    this.ring = new Mesh(new TorusGeometry(0.98, 0.008, 8, 160), new MeshBasicMaterial({ ...glow }));
    this.ring.rotation.x = Math.PI / 2;
    this.curtain = new Mesh(new CylinderGeometry(0.98, 0.98, 1, 96, 1, true), new MeshBasicMaterial({ ...glow, map: curtainTexture(), side: DoubleSide }));
    this.lamp.position.set(0, 1.1, 0.4);
    this.add(this.pool, this.ring, this.curtain, this.lamp);
  }

  /**
   * `open` is how far the pool of light has opened; `ring` how bright its ring is (full as it opens, faint once it is
   * the stage's marking); `curtain` how high the curtain of light has shimmered up (0 none); `lit` how much light the
   * stage gives off.
   */
  draw(open: number, ring: number, curtain: number, lit: number) {
    this.pool.visible = this.ring.visible = open > 0.001;
    this.pool.scale.setScalar(Math.max(0.001, open));
    this.ring.scale.setScalar(Math.max(0.001, open));
    this.pool.material.opacity = 0.06 + 0.4 * ring * (1 - 0.6 * lit);
    this.ring.position.y = 0.006;
    this.ring.material.opacity = 0.25 + 0.75 * ring;
    const height = 1.1 * Math.sin(Math.PI * Math.min(1, curtain));
    this.curtain.visible = height > 0.01;
    this.curtain.scale.y = Math.max(0.001, height);
    this.curtain.position.y = height / 2;
    this.curtain.material.opacity = 0.3 * (1 - curtain * 0.6);
    this.lamp.intensity = 2.4 * Math.max(ring, 0.15 * lit);
  }

  dispose() {
    for (const mesh of [this.pool, this.ring, this.curtain]) {
      mesh.material.map?.dispose();
      mesh.material.dispose();
      mesh.geometry.dispose();
    }
    this.lamp.dispose();
  }
}

/** A soft warm pool of light that follows the postman: a broad spot with a soft edge, and a faint glow on the table. */
export class Follow extends Group {
  private readonly spot = new SpotLight('#ffcf98', 0, 0, 0.34, 1, 1.4);
  private readonly floor: Mesh<PlaneGeometry, MeshBasicMaterial>;

  constructor() {
    super();
    this.floor = new Mesh(new PlaneGeometry(2.2, 2.2), new MeshBasicMaterial({ color: '#ffc27a', map: poolTexture(false), transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = 0.005;
    this.add(this.spot, this.spot.target, this.floor);
  }

  /** Over `at`, as strong as `much` (0 off). */
  draw(at: Vector3, much: number) {
    this.spot.position.set(at.x + 0.6, 4.6, at.z + 2.2);
    this.spot.target.position.set(at.x, 0.45, at.z);
    this.spot.intensity = 26 * much;
    this.floor.position.set(at.x, 0.005, at.z + 0.05);
    this.floor.scale.set(0.75, 0.55, 1);
    this.floor.material.opacity = 0.16 * much;
    this.floor.visible = much > 0.01;
  }

  dispose() {
    this.floor.material.map?.dispose();
    this.floor.material.dispose();
    this.floor.geometry.dispose();
    this.spot.dispose();
  }
}
