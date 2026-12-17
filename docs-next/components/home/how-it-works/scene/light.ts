/**
 * The light that becomes the set: a pool of light opens on the table where the bar from the screen lands, a ring of
 * light climbs out of it and the set appears below the ring, as a projection rising from the desk.
 */
import { AdditiveBlending, CanvasTexture, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, PointLight, TorusGeometry } from 'three';
import { POOL } from './set';

const CYAN = '#8fd8ff';

function poolTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const pen = canvas.getContext('2d')!;
  const fall = pen.createRadialGradient(256, 256, 0, 256, 256, 256);
  fall.addColorStop(0, 'rgba(255,255,255,0.55)');
  fall.addColorStop(0.6, 'rgba(255,255,255,0.16)');
  fall.addColorStop(0.93, 'rgba(255,255,255,0.3)');
  fall.addColorStop(1, 'rgba(255,255,255,0)');
  pen.fillStyle = fall;
  pen.fillRect(0, 0, 512, 512);
  pen.strokeStyle = 'rgba(255,255,255,0.35)';
  for (const r of [120, 180, 236]) {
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

  constructor() {
    super();
    this.position.set(POOL.x, 0, POOL.z);
    /* the pool is an ellipse: a unit circle, stretched along the table */
    this.scale.set(POOL.rx, 1, POOL.rz);
    const glow = { color: CYAN, transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false } as const;
    this.pool = new Mesh(new PlaneGeometry(2.2, 2.2), new MeshBasicMaterial({ ...glow, map: poolTexture() }));
    this.pool.rotation.x = -Math.PI / 2;
    this.pool.position.y = 0.004;
    this.ring = new Mesh(new TorusGeometry(0.98, 0.006, 8, 128), new MeshBasicMaterial({ ...glow }));
    this.ring.rotation.x = Math.PI / 2;
    this.curtain = new Mesh(new CylinderGeometry(0.98, 0.98, 1, 96, 1, true), new MeshBasicMaterial({ ...glow, map: curtainTexture(), side: DoubleSide }));
    this.lamp.position.set(0, 1.1, 0.4);
    this.add(this.pool, this.ring, this.curtain, this.lamp);
  }

  /**
   * `open` is how far the pool of light has opened; `height` where the climbing ring is (the set shows below it);
   * `climbing` how bright the ring and its curtain are; `lit` how much light the set gives off once it stands.
   */
  draw(open: number, height: number, climbing: number, lit: number) {
    this.pool.visible = open > 0.001;
    this.pool.scale.setScalar(Math.max(0.001, open));
    this.pool.material.opacity = 0.2 + 0.5 * climbing + 0.1 * lit;
    this.ring.visible = this.curtain.visible = climbing > 0.01;
    this.ring.position.y = height;
    this.ring.material.opacity = climbing;
    this.curtain.scale.y = Math.max(0.001, height);
    this.curtain.position.y = height / 2;
    this.curtain.material.opacity = 0.35 * climbing;
    this.lamp.intensity = 2.4 * Math.max(lit, climbing);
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
