/**
 * The How it works film in three.js, as a scene shot like a film: a dark study, a lamp, a laptop on a wooden table.
 * The question types itself on the laptop and is sent; a bar of light leaves the screen and the story rises out of
 * the table beside it: the model in the middle, the tools asleep round it, the framework with its wand, and the glass
 * record behind them. The check reads only the glass. Then the film goes back to the laptop, where the answer arrives
 * with its standing.
 *
 * `draw` puts everything where it is for a point of the story, so the film can go backwards and a still is just a
 * moment. What is on the set comes from the run it is handed (runs.json): nothing about a run is typed here.
 */
import { ACESFilmicToneMapping, Box3, Color, Fog, Light, Mesh, PCFShadowMap, PerspectiveCamera, Scene, Texture, Vector3, WebGLRenderer, type Material } from 'three';
import type { FilmEngine } from '../../stand/live';
import type { ResizeOpts } from '../../stand/stage';
import { AgentFigure } from './agent';
import { axesOf, corners, fit, type View } from './camera';
import { ARRIVES, Cast, SPEAKS } from './cast';
import { Grade } from './grade';
import { Kit } from './kit';
import { Laptop } from './laptop';
import { Projection } from './light';
import { clamp, ease, lerp, span, win } from './math';
import { ModelFigure } from './model';
import { GOLD, NIGHT } from './palette';
import { GLASS, Glass } from './record';
import { Room } from './room';
import { B, deliveredAt, shotAt, stopAt, type HowLabels } from './script';
import { GLASS_FOOT, MODEL_AT, STAGE, framesOf } from './set';
import { Sparks } from './sparks';
import { bar, comet, motes, reading, sparkle } from './trails';

const FOV = 30;

export class HowFilm implements FilmEngine<HowLabels> {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 80);
  private readonly kit = new Kit();
  private readonly room: Room;
  private readonly laptop: Laptop;
  private readonly light = new Projection();
  private readonly glass = new Glass(GLASS_FOOT);
  private readonly model: ModelFigure;
  private readonly agent: AgentFigure;
  private readonly sparks: Sparks;
  private readonly grade = new Grade();
  private readonly fog = new Fog(NIGHT, 10, 26);
  /** A phone: smaller shadows, fewer sparks, fewer pixels. */
  private readonly lite: boolean;
  private cast: Cast | null = null;
  private view: View = { W: 800, H: 500, o: {} };

  constructor(canvas: HTMLCanvasElement, labels: HowLabels) {
    this.lite = Math.min(window.innerWidth, window.innerHeight) < 700;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.localClippingEnabled = true;
    const { scene } = this;
    scene.background = new Color(NIGHT);
    scene.fog = this.fog;
    this.room = new Room(this.kit, scene, this.renderer, this.lite);
    this.laptop = new Laptop(this.kit);
    this.model = new ModelFigure(this.kit);
    this.model.position.set(MODEL_AT[0], 0, MODEL_AT[1]);
    this.agent = new AgentFigure(this.kit);
    this.sparks = new Sparks(this.lite ? 420 : 900);
    scene.add(this.room, this.laptop, this.light, this.glass, this.model, this.agent, this.sparks);
    scene.updateMatrixWorld(true);
    this.play(labels.data);
  }

  /** Puts a run on the set, freeing the one before. */
  private play(run: HowLabels['data']) {
    this.cast?.dispose();
    const cast = new Cast(run, this.kit.rise, this.glass);
    cast.plateFor(this.agent);
    this.scene.add(cast.set, cast.labels);
    this.cast = cast;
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

    /* the light: a pool opens where the bar lands, a ring climbs out of it, and the set shows below the ring */
    const rising = win(...B.rise, p);
    const glass = this.glass;
    glass.grow(p);
    const frames = framesOf(glass.bounds);
    const height = lerp(-0.02, glass.top + 0.25, ease.inOut(rising));
    this.kit.rise.constant = rising >= 1 ? 100 : height;
    const away = win(...B.away, p);
    const climbing = span(B.rise[0], B.rise[0] + 0.02, B.rise[1] - 0.05, B.rise[1] + 0.01, p);
    this.light.draw(ease.out(win(...B.pool, p)), height, climbing, rising * (1 - 0.75 * away));
    const glassShown = clamp((height - GLASS_FOOT.y) / glass.h) * (1 - away);

    /* the camera: between two shots, holding what they hold, and every card that shows */
    const { from, to, k } = shotAt(p);
    const kk = ease.inOut(k);
    const angle = { yaw: lerp(from.yaw, to.yaw, kk), pitch: lerp(from.pitch, to.pitch, kk) };
    const boxes = [0, 1].map((i) => {
      const [a, b] = [frames[from.frame][i]!, frames[to.frame][i]!];
      return new Box3(a.min.clone().lerp(b.min, kk), a.max.clone().lerp(b.max, kk));
    });
    const box = boxes[0]!.clone().union(boxes[1]!);
    const { right, up } = axesOf(angle);
    cast.draw({ p, clock, tall: !!this.view.o.portrait, right, up, risen: rising }, this.agent, this.model);
    const points = boxes.flatMap(corners);
    for (const card of cast.framed) {
      if (!card.visible) continue;
      const much = clamp(card.material.opacity);
      const [w, h] = [(card.w * card.scale.x) / 2, (card.h * card.scale.y) / 2];
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        const corner = card.position.clone().addScaledVector(right, sx * w).addScaledVector(up, sy * h);
        points.push(box.clampPoint(corner, new Vector3()).lerp(corner, much));
      }
    }
    const far = fit(this.camera, this.view, angle, box, points, 0.9, Math.sin(clock * 0.21) * 0.004);
    /* the haze starts just past what the shot holds, however far back a narrow screen puts the camera */
    this.fog.near = far + 2;
    this.fog.far = far + 18;
    for (const card of cast.faces) card.face(this.camera.quaternion);

    /* the record: each line written at its moment, lit where the check's reasons point */
    const tip = glass.draw(p, glassShown, (id) => cast.litFor(id, p));

    /* the laptop: the chat, Enter going down, the screen flaring as the light leaves it */
    const flare = span(B.beam[0] - 0.03, B.beam[0] + 0.01, B.beam[0] + 0.05, B.beam[0] + 0.12, p);
    this.laptop.draw(cast.chat(p, clock, still), 1 + 0.9 * flare, span(...B.enter, p));

    this.spark(p, clock, height, climbing, tip);
    this.renderer.render(this.scene, this.camera);
    this.grade.draw(this.renderer, this.view.W / this.view.H, clock, still);
  }

  /** Every spark of this frame. */
  private spark(p: number, clock: number, height: number, climbing: number, tip: Vector3 | null) {
    const sparks = this.sparks;
    sparks.begin();
    const screen = this.laptop.screenMiddle();
    const across = new Vector3(Math.cos(this.laptop.rotation.y), 0, -Math.sin(this.laptop.rotation.y));
    const pool = new Vector3(STAGE.x, 0.03, STAGE.z);
    bar(sparks, screen, pool, across, 1.4, win(B.beam[0], B.beam[1], p) * 1.2);
    motes(sparks, pool, STAGE.r * 0.9, height, climbing, clock);
    comet(sparks, screen, ARRIVES, win(B.askIn[0] - 0.07, B.askIn[0] + 0.02, p), '#ffd1dc', 0.6);
    if (tip) sparkle(sparks, this.agent.tip(), tip, clock, GOLD);
    const cast = this.cast!;
    if (cast.fate !== 'withheld') {
      const leave = cast.fate === 'out' ? B.outNow : B.outAfterCheck;
      comet(sparks, SPEAKS, screen, win(leave[0] + 0.04, deliveredAt(cast.fate), p), '#cdbfff', 0.8);
    }
    const [first, last] = this.glass.span;
    const y = lerp(first, last, win(...B.scan, p));
    const left = this.glass.localToWorld(new Vector3(-GLASS.w / 2 + 0.05, y, 0.03));
    const right = this.glass.localToWorld(new Vector3(GLASS.w / 2 - 0.05, y, 0.03));
    reading(sparks, left, right, span(B.scan[0], B.scan[0] + 0.02, B.scan[1] - 0.02, B.scan[1] + 0.01, p));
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
