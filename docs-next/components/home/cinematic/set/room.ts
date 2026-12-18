/**
 * The room, by night or by day as the page is. By night: a dark study, a walnut table, a city's lights far behind it
 * (already soft, as a lens with a shallow focus would see them), a warm pool of light on the table from a soft spot
 * above with no visible source (the key light, and the soft shadows), a cool rim light from behind, a warm bounce over
 * the cast, and the faint room the metal reflects. By day (`setDay`): a bright desk by a window, a pale oak table, soft
 * daylight from the sky and the window.
 */
import {
  BoxGeometry,
  CanvasTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  type MeshPhysicalMaterial,
  PlaneGeometry,
  PMREMGenerator,
  SpotLight,
  SRGBColorSpace,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { hash } from '../motion/math';
import type { Spot } from './place';
import { woodTexture } from '../look/wood';
import type { Materials } from '../look/materials';

/** Where the warm key light hangs, from the laptop: above and a little behind it, out of the picture. */
const KEY = [0, 2.25, -1.5] as const;

/** A bright wall by day: the window's light falling soft across it, a few pale out-of-focus shapes. */
function dayTexture(): CanvasTexture {
  const [w, h] = [1024, 512];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const pen = canvas.getContext('2d')!;
  const wall = pen.createLinearGradient(0, 0, 0, h);
  wall.addColorStop(0, '#f7f5f0');
  wall.addColorStop(0.6, '#efebe3');
  wall.addColorStop(1, '#e6e0d5');
  pen.fillStyle = wall;
  pen.fillRect(0, 0, w, h);
  const sun = pen.createRadialGradient(w * 0.68, h * 0.3, 0, w * 0.68, h * 0.3, w * 0.5);
  sun.addColorStop(0, 'rgba(255, 252, 240, 0.95)');
  sun.addColorStop(1, 'rgba(255, 252, 240, 0)');
  pen.fillStyle = sun;
  pen.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) {
    const [x, y] = [hash(i * 3 + 1) * w, h * (0.3 + hash(i * 5 + 2) * 0.45)];
    const r = 18 + hash(i * 7 + 3) ** 2 * 60;
    const disc = pen.createRadialGradient(x, y, 0, x, y, r);
    const tint = hash(i * 11 + 4) > 0.6 ? '200, 214, 230' : '226, 214, 190';
    disc.addColorStop(0, `rgba(${tint}, 0.22)`);
    disc.addColorStop(1, `rgba(${tint}, 0)`);
    pen.fillStyle = disc;
    pen.beginPath();
    pen.arc(x, y, r, 0, Math.PI * 2);
    pen.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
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

export class Room extends Group {
  readonly key: SpotLight;
  /** The warm bounce over the middle and the right of the table. */
  readonly bounce: SpotLight;
  private readonly env: Texture;
  private readonly owned: { dispose(): void }[] = [];
  private readonly scene: Scene;
  /** What changes between night and day. */
  private readonly looks: {
    readonly table: MeshPhysicalMaterial;
    readonly wood: readonly [Texture, Texture];
    readonly back: MeshBasicMaterial;
    readonly wall: readonly [Texture, Texture];
    readonly rim: DirectionalLight;
    readonly fill: HemisphereLight;
  };
  private day = false;

  /** `laptop`: where the screen's light comes from; `stage`: the middle of the stage the rim light falls on. */
  constructor(kit: Materials, scene: Scene, renderer: WebGLRenderer, light: boolean, laptop: Spot, stage: Spot) {
    super();
    this.scene = scene;
    /* the table */
    const wood = woodTexture();
    const oak = woodTexture(2, 1, 'oak');
    this.owned.push(wood, oak);
    const table = kit.skin('#ffffff', { map: wood, roughness: 0.5, clearcoat: 0.45, clearcoatRoughness: 0.4 });
    const top = kit.part(this, new BoxGeometry(16, 0.16, 6.4), table, [0, -0.08, 0.1]);
    top.castShadow = false;
    /* the city, far behind; by day a bright wall */
    const city = cityTexture();
    const wall = dayTexture();
    this.owned.push(city, wall);
    const back = new Mesh(new PlaneGeometry(34, 17), new MeshBasicMaterial({ map: city, color: '#c8c8c8' }));
    back.position.set(0, 3.2, -9);
    this.add(back);
    this.owned.push(back.geometry, back.material);

    /* the lights */
    this.key = new SpotLight('#ffc68a', light ? 52 : 30, 0, 0.82, 0.85, 1.55);
    this.key.position.set(laptop[0] + KEY[0], KEY[1], laptop[1] + KEY[2]);
    this.key.target.position.set(stage[0] - 0.55, 0, stage[1] - 0.1);
    this.key.castShadow = true;
    this.key.shadow.mapSize.setScalar(light ? 1024 : 2048);
    this.key.shadow.radius = 7;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.camera.near = 0.5;
    this.key.shadow.camera.far = 12;
    const rim = new DirectionalLight('#a9b8e0', 0.75);
    rim.position.set(stage[0] + 4, 4.5, -6);
    rim.target.position.set(stage[0], 0.5, stage[1]);
    /* a soft warm bounce over the middle and the right of the table, so the record and the cast read */
    const bounce = (this.bounce = new SpotLight('#ffd7a8', 32, 0, 0.8, 0.9, 1.6));
    bounce.position.set(stage[0] + 1.65, 5.2, stage[1] + 3.05);
    bounce.target.position.set(stage[0] + 1.45, 0, stage[1] - 0.35);
    bounce.castShadow = true;
    bounce.shadow.mapSize.setScalar(light ? 1024 : 2048);
    bounce.shadow.radius = 6;
    bounce.shadow.bias = -0.0004;
    const fill = new HemisphereLight('#3a4870', '#120c08', 0.38);
    const screen = new SpotLight('#bcd2ff', 1.1, 5, 0.9, 1, 1.2);
    screen.position.set(laptop[0], 0.95, laptop[1] - 0.45);
    screen.target.position.set(laptop[0] + 0.4, 0, laptop[1] + 1.6);
    this.add(this.key, this.key.target, rim, rim.target, bounce, bounce.target, fill, screen, screen.target);

    /* what the metal and the glass reflect: a dim room */
    const pmrem = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.env = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    scene.environment = this.env;
    scene.environmentIntensity = 0.16;
    this.looks = { table: table as MeshPhysicalMaterial, wood: [wood, oak], back: back.material, wall: [city, wall], rim, fill };
  }

  /**
   * Night (a dark study, a warm pool of light on the table) or day (a bright desk by a window: pale oak, a light wall,
   * soft daylight from above). The key light stays where it is, so the shadows keep their shape.
   */
  setDay(day: boolean) {
    if (day === this.day) return;
    this.day = day;
    const k = this.looks;
    k.table.map = k.wood[day ? 1 : 0];
    k.table.clearcoat = day ? 0.25 : 0.45;
    k.table.needsUpdate = true;
    k.back.map = k.wall[day ? 1 : 0];
    k.back.color.set(day ? '#ffffff' : '#c8c8c8');
    k.back.needsUpdate = true;
    this.key.color.set(day ? '#fff6e6' : '#ffc68a');
    k.rim.color.set(day ? '#ffffff' : '#a9b8e0');
    k.rim.intensity = day ? 1.6 : 0.75;
    this.bounce.color.set(day ? '#fff8ee' : '#ffd7a8');
    k.fill.color.set(day ? '#ffffff' : '#3a4870');
    k.fill.groundColor.set(day ? '#d9cbb4' : '#120c08');
    k.fill.intensity = day ? 2.1 : 0.38;
    this.scene.environmentIntensity = day ? 0.55 : 0.16;
  }

  dispose() {
    this.env.dispose();
    for (const thing of this.owned) thing.dispose();
  }
}
