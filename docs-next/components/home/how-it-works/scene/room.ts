/**
 * The room: a dark study at night. A wooden table, a city's lights far behind it (already soft, as a lens with a
 * shallow focus would see them), a desk lamp giving the warm key light and the soft shadows, a cool rim light from
 * behind, and the faint room the metal and glass reflect.
 */
import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  RepeatWrapping,
  SphereGeometry,
  SpotLight,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { hash } from './math';
import { LAPTOP, STAGE } from './set';
import type { Kit } from './kit';

/** The lamp's head: where the warm light comes from. */
const LAMP_HEAD = new Vector3(-3.55, 2.35, -1.05);

function woodTexture(): CanvasTexture {
  const [w, h] = [1024, 512];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#4a2d1a';
  pen.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const y = hash(i) * h;
    const wobble = 4 + hash(i + 9) * 14;
    pen.strokeStyle = hash(i + 3) > 0.5 ? `rgba(30, 16, 8, ${0.12 + hash(i + 5) * 0.25})` : `rgba(140, 92, 52, ${0.06 + hash(i + 7) * 0.14})`;
    pen.lineWidth = 0.6 + hash(i + 11) * 2.6;
    pen.beginPath();
    for (let x = 0; x <= w; x += 16) pen.lineTo(x, y + Math.sin(x / (90 + hash(i + 2) * 160) + i) * wobble);
    pen.stroke();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(2, 1);
  texture.anisotropy = 8;
  return texture;
}

/** Far lights, out of focus: soft discs, warm and a few cool, on the dark. */
function cityTexture(): CanvasTexture {
  const [w, h] = [1024, 512];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const pen = canvas.getContext('2d')!;
  const sky = pen.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#06080d');
  sky.addColorStop(0.55, '#0b0e16');
  sky.addColorStop(1, '#07080b');
  pen.fillStyle = sky;
  pen.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    const [x, y] = [hash(i * 3 + 1) * w, h * (0.25 + hash(i * 5 + 2) * 0.5)];
    const r = 10 + hash(i * 7 + 3) ** 2 * 46;
    const cool = hash(i * 11 + 4) > 0.78;
    const [cr, cg, cb] = cool ? [120, 170, 255] : [255, 178, 96];
    const a = 0.05 + hash(i * 13 + 5) * 0.2;
    const disc = pen.createRadialGradient(x, y, 0, x, y, r);
    disc.addColorStop(0, `rgba(${cr},${cg},${cb},${a * 0.7})`);
    disc.addColorStop(0.82, `rgba(${cr},${cg},${cb},${a})`);
    disc.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    pen.fillStyle = disc;
    pen.beginPath();
    pen.arc(x, y, r, 0, Math.PI * 2);
    pen.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** A rod between two points: the lamp's arms. */
function rod(kit: Kit, parent: Group, from: Vector3, to: Vector3, r: number, material: Parameters<Kit['part']>[2]) {
  const mesh = kit.part(parent, new CylinderGeometry(r, r, from.distanceTo(to), 12), material, [(from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2]);
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.clone().sub(from).normalize());
}

export class Room extends Group {
  readonly key: SpotLight;
  private readonly env: Texture;
  private readonly owned: { dispose(): void }[] = [];

  constructor(kit: Kit, scene: Scene, renderer: WebGLRenderer, light: boolean) {
    super();
    /* the table */
    const wood = woodTexture();
    this.owned.push(wood);
    const top = kit.part(this, new BoxGeometry(10.5, 0.16, 5.2), kit.skin('#ffffff', { map: wood, roughness: 0.5, clearcoat: 0.45, clearcoatRoughness: 0.4, clippingPlanes: [] }), [0, -0.08, -0.35]);
    top.castShadow = false;
    /* the city, far behind */
    const city = cityTexture();
    this.owned.push(city);
    const back = new Mesh(new PlaneGeometry(34, 17), new MeshBasicMaterial({ map: city, color: '#c8c8c8' }));
    back.position.set(0, 3.2, -9);
    this.add(back);
    this.owned.push(back.geometry, back.material);

    /* the lamp: a weighted base, two arms, a shade, a warm bulb */
    const metal = kit.skin('#1d1e22', { metalness: 0.8, roughness: 0.35, clippingPlanes: [] });
    const base = new Vector3(-4.35, 0, -1.75);
    const elbow = new Vector3(-4.05, 1.75, -1.6);
    kit.part(this, new CylinderGeometry(0.34, 0.38, 0.07, 32), metal, [base.x, 0.035, base.z]);
    rod(kit, this, base.clone().setY(0.07), elbow, 0.03, metal);
    rod(kit, this, elbow, LAMP_HEAD, 0.028, metal);
    const shade = [[0.05, 0.2], [0.09, 0.16], [0.16, 0.06], [0.27, -0.12], [0.28, -0.14]].map(([x, y]) => new Vector2(x!, y!));
    const head = new Group();
    head.position.copy(LAMP_HEAD);
    head.lookAt(new Vector3(-1.2, 0, 0.1));
    head.rotateX(-Math.PI / 2);
    this.add(head);
    const lampShade = kit.part(head, new LatheGeometry(shade, 32), kit.skin('#2a2b30', { metalness: 0.7, roughness: 0.4, side: 2, clippingPlanes: [] }));
    lampShade.castShadow = false;
    const bulb = kit.part(head, new SphereGeometry(0.07, 16, 12), new MeshBasicMaterial({ color: '#fff1d6' }), [0, -0.06, 0]);
    bulb.castShadow = false;
    const glow = kit.glow('#ffb565', 1.4, 0.55);
    glow.position.set(0, -0.12, 0);
    head.add(glow);

    /* the lights */
    this.key = new SpotLight('#ffc68a', light ? 52 : 46, 0, 0.82, 0.85, 1.55);
    this.key.position.copy(LAMP_HEAD).add(new Vector3(0, -0.1, 0));
    this.key.target.position.set(-0.6, 0, -0.15);
    this.key.castShadow = true;
    this.key.shadow.mapSize.setScalar(light ? 1024 : 2048);
    this.key.shadow.radius = 7;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.camera.near = 0.5;
    this.key.shadow.camera.far = 12;
    const rim = new DirectionalLight('#7f9fff', 1.5);
    rim.position.set(STAGE.x + 4, 4.5, -6);
    rim.target.position.set(STAGE.x, 0.5, STAGE.z);
    const fill = new HemisphereLight('#3a4870', '#120c08', 0.38);
    const screen = new SpotLight('#bcd2ff', 1.1, 5, 0.9, 1, 1.2);
    screen.position.set(LAPTOP.x, 0.95, LAPTOP.z - 0.45);
    screen.target.position.set(LAPTOP.x + 0.4, 0, LAPTOP.z + 1.6);
    this.add(this.key, this.key.target, rim, rim.target, fill, screen, screen.target);

    /* what the metal and the glass reflect: a dim room */
    const pmrem = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.env = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    scene.environment = this.env;
    scene.environmentIntensity = 0.16;
  }

  dispose() {
    this.env.dispose();
    for (const thing of this.owned) thing.dispose();
  }
}
