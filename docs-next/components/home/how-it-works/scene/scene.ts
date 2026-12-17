/**
 * The How it works film in three.js, shot like a film: a dark study, a lamp, a laptop on a wooden table, and the glass
 * record on the right. The question types itself on the laptop and is sent; a bar of light leaves the screen and opens
 * a ring of light on the table, and the cast jumps in and settles on it: the model (a brain on its plinth), two tools
 * (a barometer for weather, a magnifying glass for search) and the framework, a postman who carries every message and
 * writes the record. A step's lines rise over him as it writes them and fly to the glass when it commits. When the app
 * turned checking on, a flowchart fairy reads the glass. The answer goes back to the laptop with its standing.
 *
 * `draw` puts everything where it is for a point of the story, so the film can go backwards and a still is just a
 * moment. What is on the set comes from the run it is handed (runs.json): nothing about a run is typed here.
 */
import { ACESFilmicToneMapping, Box3, Color, Fog, Light, Matrix4, Mesh, PCFShadowMap, PerspectiveCamera, Quaternion, Scene, Texture, Vector3, WebGLRenderer, type Material } from 'three';
import type { FilmEngine } from '../../stand/live';
import type { ResizeOpts } from '../../stand/stage';
import { Brain } from './brain';
import { axesOf, corners, fit, type View } from './camera';
import type { Card } from './card';
import { Cast } from './cast';
import { Grade } from './grade';
import { Kit } from './kit';
import { Laptop } from './laptop';
import { Follow, Projection } from './light';
import { clamp, ease, lerp, span, win } from './math';
import { NIGHT } from './palette';
import { Glass } from './record';
import { Room } from './room';
import { B, deliveredAt, shotAt, shotsOf, stopAt, type HowLabels, type ShotKey } from './script';
import { BRAIN, POOL, framesOf } from './set';
import { Postman } from './postman';
import { Sparks } from './sparks';
import { bar, comet, motes } from './trails';

const FOV = 30;

/** How much something off the shot still pulls the camera: fully near the shot, not at all far from it. */
const pull = (box: Box3, at: Vector3) => 1 - clamp((box.distanceToPoint(at) - 0.15) / 0.25);

export class HowFilm implements FilmEngine<HowLabels> {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 80);
  private readonly kit = new Kit();
  private readonly room: Room;
  private readonly laptop: Laptop;
  private readonly light = new Projection();
  private readonly follow = new Follow();
  private readonly glass: Glass;
  private readonly brain: Brain;
  private readonly postman: Postman;
  private readonly sparks: Sparks;
  private readonly grade = new Grade();
  private readonly fog = new Fog(NIGHT, 10, 26);
  /** A phone: smaller shadows, fewer sparks, fewer pixels, a lighter brain. */
  private readonly lite: boolean;
  private cast: Cast | null = null;
  private shots = new Map<boolean, readonly ShotKey[]>();
  private view: View = { W: 800, H: 500, o: {} };

  constructor(canvas: HTMLCanvasElement, labels: HowLabels) {
    this.lite = Math.min(window.innerWidth, window.innerHeight) < 700;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    const { scene, kit } = this;
    scene.background = new Color(NIGHT);
    scene.fog = this.fog;
    this.room = new Room(kit, scene, this.renderer, this.lite);
    this.laptop = new Laptop(kit);
    this.glass = new Glass(kit);
    this.brain = new Brain(kit, this.lite ? 0.65 : 1);
    this.brain.position.set(BRAIN.x, 0, BRAIN.z);
    this.brain.rotation.y = BRAIN.turn;
    this.postman = new Postman(kit);
    this.sparks = new Sparks(this.lite ? 420 : 900);
    scene.add(this.room, this.laptop, this.light, this.follow, this.glass, this.brain, this.postman, this.sparks);
    scene.updateMatrixWorld(true);
    this.play(labels.data);
  }

  /** Puts a run on the set, freeing the one before. */
  private play(run: HowLabels['data']) {
    this.cast?.dispose();
    const cast = new Cast(run, this.glass);
    this.scene.add(cast.set, cast.labels);
    this.cast = cast;
    this.shots.clear();
  }

  setLabels(labels: HowLabels) {
    if (labels.data !== this.cast?.run) this.play(labels.data);
  }

  /** The film is a dark room whichever theme the page wears: nothing to read from it. */
  readPalette() {}

  resize(W: number, H: number, dpr: number, o: ResizeOpts = {}) {
    this.view = { W, H, o };
    const ratio = Math.min(dpr, this.lite ? 1.5 : 2);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(W, H, false);
    this.camera.aspect = W / H;
    this.camera.updateProjectionMatrix();
    this.sparks.pixels = (H * ratio) / (2 * Math.tan((FOV * Math.PI) / 360));
  }

  draw(t: number, clock: number) {
    const cast = this.cast;
    if (!cast) return;
    const p = stopAt(t);
    const still = !!this.view.o.still;
    const tall = !!this.view.o.portrait;

    /* the light: a ring opens where the bar lands, a curtain shimmers up from it, and the ring stays, faint */
    const open = ease.out(win(...B.pool, p));
    const ring = span(B.pool[0], B.pool[1], B.jumpPostman[1], B.plates[3], p);
    this.light.draw(open, ring, win(B.curtain[0], B.curtain[3], p), win(B.jumpPostman[1], B.plates[3], p));

    /* the camera: between two shots, holding what they hold, every card that shows, and the postman near them */
    const shots = this.shots.get(tall) ?? shotsOf(cast.fate, tall, cast.commits);
    this.shots.set(tall, shots);
    const { from, to, k } = shotAt(shots, p);
    const kk = ease.inOut(k);
    const angle = { yaw: lerp(from.yaw, to.yaw, kk), pitch: lerp(from.pitch, to.pitch, kk) };
    const { right, up, ahead } = axesOf(angle);
    const view = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(new Vector3(), ahead, new Vector3(0, 1, 0)));
    cast.draw({ p, clock, tall, right, up, view }, this.postman, this.brain);
    const frames = framesOf(this.glass.bounds, this.glass.head, this.postman.position);
    const [a, b] = [frames[from.frame], frames[to.frame]];
    const box = new Box3(a.min.clone().lerp(b.min, kk), a.max.clone().lerp(b.max, kk));
    const points = corners(box);
    const keep = (at: Vector3, weight: number) => {
      if (weight > 0.001) points.push(box.clampPoint(at, new Vector3()).lerp(at, weight));
    };
    const cornersOf = (card: Card) => {
      const [w, h] = [(card.w * card.scale.x) / 2, (card.h * card.scale.y) / 2];
      return ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([sx, sy]) => card.position.clone().addScaledVector(right, sx * w).addScaledVector(up, sy * h));
    };
    /* a card is kept whole from the moment it starts to show, so a line being written never starts off the screen */
    for (const card of cast.framed) if (card.visible) for (const corner of cornersOf(card)) keep(corner, clamp(card.material.opacity * 4));
    if (this.postman.visible) for (const corner of corners(new Box3().setFromObject(this.postman))) keep(corner, pull(box, corner));
    if (cast.fairy?.visible) for (const corner of corners(new Box3().setFromObject(cast.fairy))) keep(corner, 1);
    const far = fit(this.camera, this.view, angle, box, points, 0.9, Math.sin(clock * 0.21) * 0.004);
    /* the haze starts just past what the shot holds, however far back a narrow screen puts the camera */
    this.fog.near = far + 2;
    this.fog.far = far + 18;
    for (const card of cast.faces) card.face(this.camera.quaternion);

    /* the light that follows him: the rest of the table stays lit, a little dimmer */
    const followed = cast.follow(p);
    this.follow.draw(this.postman.position, followed);
    this.room.bounce.intensity = 32 * (1 - 0.15 * followed);

    /* the record: each line lands at its step's commit, lit where the standing's reasons point */
    const landing = this.glass.draw(p, (id) => cast.litFor(id, p));

    /* the laptop: the chat, Enter going down, the screen flaring as the light leaves it */
    const flare = span(B.beam[0] - 0.03, B.beam[0] + 0.01, B.beam[0] + 0.05, B.beam[0] + 0.12, p);
    this.laptop.draw(cast.chat(p, clock, still), 1 + 0.9 * flare, span(...B.enter, p));

    this.spark(p, clock, landing);
    this.renderer.render(this.scene, this.camera);
    this.grade.draw(this.renderer, this.view.W / this.view.H, clock, still);
  }

  /** Every spark of this frame. */
  private spark(p: number, clock: number, landing: readonly Vector3[]) {
    const sparks = this.sparks;
    const cast = this.cast!;
    sparks.begin();
    const screen = this.laptop.screenMiddle();
    const across = new Vector3(Math.cos(this.laptop.rotation.y), 0, -Math.sin(this.laptop.rotation.y));
    const pool = new Vector3(POOL.x, 0.03, POOL.z);
    bar(sparks, screen, pool, across, 1.4, win(B.beam[0], B.beam[1], p) * 1.2);
    const curtain = win(B.curtain[0], B.curtain[3], p);
    motes(sparks, pool, POOL.rz * 0.9, 1.1 * Math.sin(Math.PI * curtain), span(B.curtain[0], B.curtain[1], B.curtain[2], B.curtain[3], p), clock);
    /* your question leaves the screen for his hand */
    const [left, home] = cast.asked();
    comet(sparks, left, home, win(...B.askIn, p), '#ffd1dc', 0.5);
    for (const at of cast.writing) sparks.light(at, 0.1, 0.9, '#fff3d2');
    for (const at of landing) sparks.light(at, 0.16, 1, '#ffffff');
    if (cast.wand) sparks.light(cast.wand, 0.12, 1, '#c8ffe8');
    const at = deliveredAt(cast.fate);
    comet(sparks, this.postman.carry(), screen, win(at - 0.04, at, p), '#cdbfff', 0.3);
    sparks.end();
  }

  /** Frees everything the scene holds, then gives the WebGL context back: a page left and revisited must not keep one. */
  destroy() {
    this.cast?.dispose();
    this.cast = null;
    this.kit.dispose();
    this.room.dispose();
    this.laptop.dispose();
    this.light.dispose();
    this.follow.dispose();
    this.glass.dispose();
    this.sparks.dispose();
    this.grade.dispose();
    this.scene.traverse((node) => {
      if ((node as Light).isLight) (node as Light).dispose();
      const mesh = node as Mesh;
      mesh.geometry?.dispose();
      const materials: Material[] = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const material of materials) {
        for (const value of Object.values(material)) if (value instanceof Texture) value.dispose();
        material.dispose();
      }
    });
    this.scene.environment = null;
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
