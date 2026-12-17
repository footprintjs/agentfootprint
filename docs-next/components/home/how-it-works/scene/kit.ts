/**
 * What the cast is made of: lit materials that remember everything they make (so the scene frees it all), the plane
 * the set rises through when the light makes it, eyes that open and close, and a soft glow.
 */
import {
  AdditiveBlending,
  CanvasTexture,
  CapsuleGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  Plane,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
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

  /** Two eyes on a face, open or shut. `at` is the middle between them; `gap` how far apart. */
  eyes(parent: Object3D, at: Spot, gap: number, r: number): Eyes {
    const open = new Group();
    const shut = new Group();
    const black = this.skin('#0b0b10', { roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
    const shine = this.skin('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.8 });
    const lid = this.skin('#1a1a22', { roughness: 0.5 });
    for (const side of [-1, 1]) {
      const x = at[0] + side * gap;
      this.part(open, new SphereGeometry(r, 16, 12), black, [x, at[1], at[2]]);
      this.part(open, new SphereGeometry(r * 0.32, 8, 6), shine, [x + r * 0.35, at[1] + r * 0.38, at[2] + r * 0.82]);
      const arc = this.part(shut, new TorusGeometry(r * 0.85, r * 0.2, 6, 14, Math.PI), lid, [x, at[1] + r * 0.2, at[2] + r * 0.3]);
      arc.rotation.z = Math.PI;
    }
    parent.add(open, shut);
    return {
      set(awake: number) {
        open.visible = awake >= 0.5;
        shut.visible = awake < 0.5;
      },
    };
  }

  /** A capsule between two heights: an arm, a leg, a handle. */
  capsule(parent: Object3D, r: number, length: number, material: Material, at: Spot): Mesh {
    return this.part(parent, new CapsuleGeometry(r, length, 4, 10), material, at);
  }

  dispose() {
    for (const thing of this.made) thing.dispose();
    this.made.length = 0;
    this.glowMap = null;
  }
}

export interface Eyes {
  set(awake: number): void;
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
