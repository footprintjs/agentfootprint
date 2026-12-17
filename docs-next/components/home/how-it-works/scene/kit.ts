/**
 * What the cast is made of: lit materials that remember everything they make (so the scene frees it all), the plane
 * the set rises through when the light makes it, and a soft glow.
 */
import {
  AdditiveBlending,
  CanvasTexture,
  Mesh,
  MeshPhysicalMaterial,
  Plane,
  Sprite,
  SpriteMaterial,
  Vector3,
  type BufferGeometry,
  type Material,
  type MeshPhysicalMaterialParameters,
  type Object3D,
  type Texture,
} from 'three';

type Spot = readonly [number, number, number];

export class Kit {
  private readonly made: { dispose(): void }[] = [];
  private glowMap: Texture | null = null;

  /** `rise`: everything below it shows; it climbs as the set rises out of the light. Kits of one set share it. */
  constructor(readonly rise = new Plane(new Vector3(0, -1, 0), 100)) {}

  keep<T extends { dispose(): void }>(thing: T): T {
    this.made.push(thing);
    return thing;
  }

  /** A lit surface: porcelain by default, glossy where `clearcoat` says, glowing where `emissive` says. */
  skin(color: string, o: MeshPhysicalMaterialParameters = {}): MeshPhysicalMaterial {
    return this.keep(new MeshPhysicalMaterial({ color, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35, clippingPlanes: [this.rise], ...o }));
  }

  /** A mesh, placed in `parent`. Casts and catches shadows. */
  part(parent: Object3D, geometry: BufferGeometry, material: Material, at: Spot = [0, 0, 0], scale?: Spot): Mesh {
    const mesh = new Mesh(this.keep(geometry), material);
    mesh.position.set(...at);
    if (scale) mesh.scale.set(...scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /** A soft round glow, drawn over what is behind it. */
  glow(color: string, size: number, opacity = 1): Sprite {
    this.glowMap ??= this.keep(glowTexture());
    const sprite = new Sprite(this.keep(new SpriteMaterial({ map: this.glowMap, color, blending: AdditiveBlending, transparent: true, opacity, depthWrite: false, toneMapped: false })));
    sprite.scale.setScalar(size);
    return sprite;
  }

  dispose() {
    for (const thing of this.made) thing.dispose();
    this.made.length = 0;
    this.glowMap = null;
  }
}

function glowTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const pen = canvas.getContext('2d')!;
  const fall = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
  fall.addColorStop(0, 'rgba(255,255,255,1)');
  fall.addColorStop(0.18, 'rgba(255,255,255,0.55)');
  fall.addColorStop(0.5, 'rgba(255,255,255,0.12)');
  fall.addColorStop(1, 'rgba(255,255,255,0)');
  pen.fillStyle = fall;
  pen.fillRect(0, 0, 128, 128);
  return new CanvasTexture(canvas);
}
