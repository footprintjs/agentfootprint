/**
 * The How it works film in three.js, shot like a film: a study by night or a bright desk by day (as the site's theme
 * is), a laptop on a wooden table, and the record as a header over the film, always on screen. The question types
 * itself on the laptop and is sent; a bar of light leaves the screen and opens a ring of light on the table, and the
 * cast jumps in and settles on it: the model (a hologram of a brain, points and lines of light over a dark base), two
 * tools (a weather station for weather, a magnifying glass for search) and the framework, a postman who carries every
 * message and writes the record. A line shows on the header as pending while his step writes it and turns written
 * when the step commits, its light rising from him to its row. When the app turned checking on, a flowchart fairy
 * comes up under the header and reads its lines, ticking each one the run checked. The answer goes back to the laptop
 * with its standing, which shows under the record.
 *
 * `draw` puts everything where it is for a point of the story, so the film can go backwards and a still is just a
 * moment. What is on the set comes from the run it is handed (runs.json): nothing about a run is typed here.
 */
import { ACESFilmicToneMapping, Box3, Color, Fog, Light, Mesh, PCFShadowMap, PerspectiveCamera, Scene, Texture, Vector3, WebGLRenderer, type Material } from 'three';
import type { FilmEngine } from '../../stand/live';
import type { ResizeOpts } from '../../stand/stage';
import {
  Follow,
  Framing,
  Grade,
  Hologram,
  Laptop,
  Ledger,
  Materials,
  NIGHT,
  Postman,
  Projection,
  Room,
  Sparks,
  axesOf,
  bar,
  clamp,
  comet,
  corners,
  ease,
  fit,
  inkOf,
  ledgerView,
  lerp,
  motes,
  paintLedger,
  pictureLayout,
  pictureRowAt,
  pull,
  shotAt,
  span,
  win,
  type Card,
  type PictureInk,
  type ShotKey,
  type View,
} from '../../cinematic';
import { Cast } from './cast';
import { recordNote } from '../omitted';
import { FILM_WORDS, LEDGER_WORDS } from './labels';
import { LAPTOP, POOL, framesOf, type FrameName } from './places';
import { B, deliveredAt, linkOf, shotsOf, stopAt, type HowLabels } from './script';

const FOV = 30;

/** The colours a frame is drawn in, read from the site's theme: night (dark) or day (light), and its brand yellows. */
interface Tone {
  readonly day: boolean;
  /** --yellow: the ring, the stage's light, the lines' light. */
  readonly brand: string;
  /** --yellow-light by night, --color-fd-primary (the deeper gold ink) by day: what must read on the room. */
  readonly ink: string;
  /** --bg: the room's far colour by day. */
  readonly room: string;
}
const NIGHT_TONE: Tone = { day: false, brand: '#ffc700', ink: '#ffd333', room: NIGHT };

/** How many lines the header's window holds: four on a wide screen, the newest on a phone (two in a phone's still). */
const ROWS = { wide: 4, tall: 1, stillTall: 2 } as const;
/** How far in front of the camera the fairy flies while she reads the header, in units. */
const FAIRY_DEPTH = 4;

export class HowFilm implements FilmEngine<HowLabels> {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.1, 80);
  private readonly kit = new Materials();
  private readonly room: Room;
  private readonly laptop: Laptop;
  private readonly light = new Projection(POOL);
  private readonly follow = new Follow();
  private readonly model: Hologram;
  private readonly postman: Postman;
  private readonly sparks: Sparks;
  private readonly grade = new Grade();
  private readonly fog = new Fog(NIGHT, 10, 26);
  /** The record: the header over the film. None in a still (it draws into a canvas off the page). */
  private readonly ledger: Ledger | null;
  /** Where the header's bottom edge is with its window full, for the camera (open, it lies over the film). */
  private headerBottom = 0;
  /** A phone: smaller shadows, fewer sparks, fewer pixels, fewer points in the model. */
  private readonly lite: boolean;
  private tone: Tone = NIGHT_TONE;
  /** The theme's colours for the header a still paints (it has no HTML header). */
  private ink: PictureInk | null = null;
  /** Where the last frame was drawn, on the cursor: the still paints its header as it stands there. */
  private drawnAt = 0;
  private cast: Cast | null = null;
  private shots = new Map<boolean, readonly ShotKey<FrameName>[]>();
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
    this.room = new Room(kit, scene, this.renderer, this.lite, [LAPTOP.x, LAPTOP.z], [POOL.x, POOL.z]);
    this.laptop = new Laptop(kit, LAPTOP);
    this.model = new Hologram(kit, FILM_WORDS.modelName, this.lite ? 0.45 : 1);
    this.postman = new Postman(kit);
    this.sparks = new Sparks(this.lite ? 420 : 900);
    scene.add(this.room, this.laptop, this.light, this.follow, this.model, this.postman, this.sparks);
    scene.updateMatrixWorld(true);
    this.ledger = canvas.parentElement ? new Ledger(canvas.parentElement, LEDGER_WORDS) : null;
    this.paint(NIGHT_TONE);
    this.play(labels.data);
  }

  /** Puts a run on the set (and its lines on the header), freeing the one before. */
  private play(run: HowLabels['data']) {
    this.cast?.dispose();
    const cast = new Cast(run);
    this.scene.add(cast.set, cast.labels);
    this.cast = cast;
    cast.fairy?.setDay(this.tone.day);
    this.shots.clear();
    if (this.ledger) {
      this.ledger.write(cast.rows, cast.moments, cast.ticks);
      this.ledger.setNote(recordNote(run));
      this.ledger.foot.replaceChildren(cast.foot);
      this.measure();
    }
  }

  setLabels(labels: HowLabels) {
    if (labels.data !== this.cast?.run) this.play(labels.data);
  }

  /** The site's theme: a dark page gets the study at night, a light one the desk by day; the brand yellow from its tokens. */
  readPalette(el: Element) {
    const css = getComputedStyle(el);
    const token = (name: string, or: string) => css.getPropertyValue(name).trim() || or;
    const day = !document.documentElement.classList.contains('dark');
    this.ink = inkOf(el);
    this.paint({
      day,
      brand: token('--yellow', NIGHT_TONE.brand),
      ink: day ? token('--color-fd-primary', '#a67c00') : token('--yellow-light', NIGHT_TONE.ink),
      room: day ? token('--bg', '#fbfaf8') : NIGHT,
    });
  }

  private paint(tone: Tone) {
    this.tone = tone;
    const { day } = tone;
    /* by day the far room is a little deeper than the page, so the table's edge and the wall read */
    const far = new Color(tone.room);
    if (day) far.lerp(new Color('#e7e1d6'), 0.55);
    (this.scene.background as Color).copy(far);
    this.fog.color.copy(far);
    this.room.setDay(day);
    this.grade.day = day;
    this.light.tone(day ? tone.ink : tone.brand, day);
    this.follow.tone(day ? tone.brand : tone.ink, day);
    this.model.setDay(day);
    this.cast?.fairy?.setDay(day);
    this.sparks.day = day;
    this.renderer.toneMappingExposure = day ? 1.0 : 1.05;
  }

  resize(W: number, H: number, dpr: number, o: ResizeOpts = {}) {
    this.view = { W, H, o };
    const ratio = Math.min(dpr, this.lite ? 1.5 : 2);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(W, H, false);
    this.camera.aspect = W / H;
    this.camera.updateProjectionMatrix();
    this.sparks.pixels = (H * ratio) / (2 * Math.tan((FOV * Math.PI) / 360));
    this.model.pixels = this.sparks.pixels;
    this.measure();
  }

  /** The header's height with its window full: read once per layout (the shell has set the stage's sizes by now). */
  private measure() {
    if (!this.ledger || this.view.o.still) return;
    this.headerBottom = this.ledger.closedBottom(this.view.o.portrait ? ROWS.tall : ROWS.wide);
  }

  draw(t: number, clock: number) {
    const cast = this.cast;
    if (!cast) return;
    const p = stopAt(t);
    const still = !!this.view.o.still;
    const tall = !!this.view.o.portrait;
    const tone = this.tone;

    /* the light: a ring opens where the bar lands, a curtain shimmers up from it, and the ring stays, faint */
    const open = ease.out(win(...B.pool, p));
    const ring = span(B.pool[0], B.pool[1], B.jumpPostman[1], B.plates[3], p);
    this.light.draw(open, ring, win(B.curtain[0], B.curtain[3], p), win(B.jumpPostman[1], B.plates[3], p));

    /* the record: every line on the header as it stands at p; it opens to every line with the standing under it */
    const opened = p >= cast.standingAt[0];
    const reading = this.reading(p);
    this.ledger?.draw(p, { rows: tall ? ROWS.tall : ROWS.wide, open: opened, lit: (i) => cast.litFor(i, p), foot: opened, focus: reading?.i });
    /* the camera fits the scene below the closed header; opened, the header lies over the scene, which steps back. A
       still paints its header at its top (paintOver), so it fits the scene below that */
    this.drawnAt = p;
    const clear = still ? this.picture().bottom + 8 : this.ledger ? this.headerBottom + 10 : 0;
    const view: View = { ...this.view, clear };

    /* the camera: between two shots, holding what they hold, every card that shows, and the postman near them */
    const shots = this.shots.get(tall) ?? shotsOf(cast.fate, tall);
    this.shots.set(tall, shots);
    const { from, to, k } = shotAt(shots, p);
    const kk = ease.inOut(k);
    const angle = { yaw: lerp(from.yaw, to.yaw, kk), pitch: lerp(from.pitch, to.pitch, kk) };
    const { right, up } = axesOf(angle);
    cast.draw({ p, clock, tall, right, up }, this.postman, this.model);
    const frames = framesOf(this.postman.position);
    const [a, b] = [frames[from.frame], frames[to.frame]];
    const shot = new Framing(new Box3(a.min.clone().lerp(b.min, kk), a.max.clone().lerp(b.max, kk)));
    const { box } = shot;
    const keep = (at: Vector3, weight: number) => shot.keep(at, weight);
    const cornersOf = (card: Card) => {
      const [w, h] = [(card.w * card.scale.x) / 2, (card.h * card.scale.y) / 2];
      return ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([sx, sy]) => card.position.clone().addScaledVector(right, sx * w).addScaledVector(up, sy * h));
    };
    /* a card is kept whole from the moment it starts to show */
    for (const card of cast.framed) if (card.visible) for (const corner of cornersOf(card)) keep(corner, clamp(card.material.opacity * 4));
    if (this.postman.visible) for (const corner of corners(new Box3().setFromObject(this.postman))) keep(corner, pull(box, corner));
    const far = fit(this.camera, view, angle, box, shot.points, 0.9, Math.sin(clock * 0.21) * 0.004);
    /* the haze starts just past what the shot holds, however far back a narrow screen puts the camera */
    this.fog.near = far + 2;
    this.fog.far = far + 18;
    this.camera.updateMatrixWorld();
    for (const card of cast.faces) card.face(this.camera.quaternion);

    /* the check: the fairy comes up under the header and reads it, her wand on each line she ticks */
    const wand = this.check(p, clock, clear, reading);

    /* the light that follows him: the rest of the table stays lit, a little dimmer */
    const followed = cast.follow(p);
    this.follow.draw(this.postman.position, followed);
    this.room.bounce.intensity = (tone.day ? 22 : 32) * (1 - 0.15 * followed);

    /* the laptop: the chat, Enter going down, the screen flaring as the light leaves it */
    const flare = span(B.beam[0] - 0.03, B.beam[0] + 0.01, B.beam[0] + 0.05, B.beam[0] + 0.12, p);
    this.laptop.draw(cast.chat(p, clock, still), 1 + 0.9 * flare, span(...B.enter, p));

    this.spark(p, clock, wand);
    this.renderer.render(this.scene, this.camera);
    this.grade.draw(this.renderer, this.view.W / this.view.H, clock, still);
  }

  /** Line `i`'s bottom edge on the stage: on the HTML header, or (a still) on the header the still paints. */
  private rowAt(i: number, along: number) {
    if (!this.view.o.still) return this.ledger?.rowAt(i, along) ?? null;
    const cast = this.cast!;
    const rows = this.view.o.portrait ? ROWS.stillTall : ROWS.wide;
    const k = ledgerView(cast.moments, cast.ticks, this.drawnAt, rows, false, i).lines.findIndex((line) => line.i === i);
    return k < 0 ? null : pictureRowAt(this.picture(), k, along);
  }

  /** Where a still's header goes, by the still's width. */
  private picture() {
    const tall = !!this.view.o.portrait;
    return pictureLayout(this.view.W, tall, tall ? ROWS.stillTall : ROWS.wide, true);
  }

  /** A still's header: the record's lines as they stand at the frame just drawn, from the same view as the live header. */
  paintOver(pen: CanvasRenderingContext2D) {
    const cast = this.cast;
    if (!cast || !this.ink || !this.view.o.still) return;
    const at = this.picture();
    const rows = this.view.o.portrait ? ROWS.stillTall : ROWS.wide;
    const p = this.drawnAt;
    const view = ledgerView(cast.moments, cast.ticks, p, rows, false, this.reading(p)?.i);
    paintLedger(pen, pen.canvas.width / this.view.W, at, view, cast.rows, LEDGER_WORDS, this.ink, recordNote(cast.run));
  }

  /** A point on the stage (CSS pixels) as a point in the room, `depth` units in front of the camera along its ray. */
  private toRoom(x: number, y: number, depth: number): Vector3 {
    const { W, H } = this.view;
    const ray = new Vector3((x / W) * 2 - 1, 1 - (y / H) * 2, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    return this.camera.position.clone().addScaledVector(ray, depth);
  }

  /** How many room units one CSS pixel is, `depth` units in front of the camera. */
  private unitsPerPixel(depth: number): number {
    return (2 * depth * Math.tan((FOV * Math.PI) / 360)) / this.view.H;
  }

  /** The line the check is reading while the fairy is up: the last tick that has come, else the first to come. */
  private reading(p: number): { readonly i: number; readonly at: number } | undefined {
    const cast = this.cast!;
    if (!cast.fairy || p < B.fairy[0] || p >= cast.standingAt[0]) return undefined;
    const ticks = cast.ticks.flatMap((tick, i) => (tick ? [{ i, at: tick.at }] : []));
    return [...ticks].reverse().find((tick) => p >= tick.at - 0.03) ?? ticks[0];
  }

  /**
   * The fairy, when the app turned checking on: she flies up under the header, then under each line the check ticks as
   * its tick appears, her wand's light reaching up to it. She is placed on the screen (in front of the scene), so the
   * camera never goes to her. Hands back her wand's light: where it starts and the line it reaches, or null.
   */
  private check(p: number, clock: number, clear: number, at: { readonly i: number; readonly at: number } | undefined): { from: Vector3; to: Vector3; much: number } | null {
    const cast = this.cast!;
    const fairy = cast.fairy;
    if (!fairy) return null;
    /* she is gone as the record opens to every line for the standing */
    const much = span(...B.fairy, p) * (1 - win(cast.standingAt[0] - 0.04, cast.standingAt[0], p));
    fairy.visible = much > 0.01;
    if (cast.checkTag) cast.checkTag.visible = false;
    if (!fairy.visible) return null;
    const { W, H } = this.view;
    const tall = !!this.view.o.portrait;
    const row = at ? this.rowAt(at.i, 0.86) : null;
    const under = Math.max(clear, this.ledger?.bottom() ?? 0);
    const x = row ? row.x : W * 0.62;
    const y = under + H * (tall ? 0.1 : 0.13);
    const sway = Math.sin(clock * 2.2) * 4;
    const size = ((tall ? 0.13 : 0.17) * H * this.unitsPerPixel(FAIRY_DEPTH)) / (0.45 * 2.3);
    fairy.draw(clock, much, size);
    fairy.position.copy(this.toRoom(x - 24, y + sway, FAIRY_DEPTH));
    fairy.quaternion.copy(this.camera.quaternion);
    fairy.rotateZ(0.35);
    fairy.updateMatrixWorld(true);
    /* her words under her */
    const tag = cast.checkTag;
    if (tag) {
      tag.visible = true;
      tag.position.copy(this.toRoom(x - 24, y + H * (tall ? 0.09 : 0.11), FAIRY_DEPTH));
      tag.show(much, false);
      tag.scale.multiplyScalar((22 * this.unitsPerPixel(FAIRY_DEPTH)) / 0.14);
      tag.face(this.camera.quaternion);
    }
    if (!row || much < 0.3) return null;
    const reading = at && p >= at.at - 0.05 && p < at.at + 0.06 ? 1 : 0.35;
    return { from: fairy.tip(), to: this.toRoom(row.x, row.y - 4, FAIRY_DEPTH), much: reading };
  }

  /** Every spark of this frame. */
  private spark(p: number, clock: number, wand: { from: Vector3; to: Vector3; much: number } | null) {
    const sparks = this.sparks;
    const cast = this.cast!;
    const { day, brand, ink } = this.tone;
    /* by night the light is added: white cores, brand-yellow edges; by day it is laid on in the deeper gold */
    const core = day ? ink : '#ffffff';
    const glow = day ? brand : ink;
    sparks.begin();
    const screen = this.laptop.screenMiddle();
    const across = new Vector3(Math.cos(this.laptop.rotation.y), 0, -Math.sin(this.laptop.rotation.y));
    const pool = new Vector3(POOL.x, 0.03, POOL.z);
    bar(sparks, screen, pool, across, 1.4, win(B.beam[0], B.beam[1], p) * 1.2, core, glow);
    const curtain = win(B.curtain[0], B.curtain[3], p);
    motes(sparks, pool, POOL.rz * 0.9, 1.1 * Math.sin(Math.PI * curtain), span(B.curtain[0], B.curtain[1], B.curtain[2], B.curtain[3], p), clock, glow);
    /* your question leaves the screen for his hand */
    const [left, home] = cast.asked();
    comet(sparks, left, home, win(...B.askIn, p), day ? '#c0264f' : '#ffd1dc', 0.5, core);
    for (const at of cast.writing) sparks.light(at, 0.1, 0.9, glow);
    /* each committed line's light rises to its row on the header, which turns written as it arrives: from his cap, or
       from the model for the model's own reply */
    if (this.ledger) {
      const crown = this.postman.crown();
      cast.moments.forEach((m, i) => {
        const [go, land] = linkOf(m);
        if (p < go || p >= land) return;
        const from = cast.fromModel[i] ? cast.modelTop : crown;
        const row = this.ledger!.rowAt(i, 0.3);
        if (row) comet(sparks, from, this.toRoom(row.x, row.y, from.distanceTo(this.camera.position)), win(go, land, p), glow, 0.25, core);
      });
    }
    if (wand) {
      /* her wand's light to the line she reads: a beam with a bright core, a pulse running up it, and a spot where it
         lands on the line, so it reads at a glance on a wide screen (finer on a phone, where she is near). By day the
         light is laid on, not added, so it is a thin gold thread with a faint halo: dots laid on each other would pile
         up into a heavy streak */
      const z = this.view.o.portrait ? 0.6 : 1;
      const [halo, thread, pulse, n] = day ? [0.05, 0.022, 0.07, 40] : [0.085, 0.035, 0.13, 26];
      sparks.light(wand.from, (day ? 0.1 : 0.16) * z, 1, day ? ink : '#c8ffe8');
      for (let j = 0; j <= n; j++) {
        const at = wand.from.clone().lerp(wand.to, j / n);
        const k = wand.much * (0.45 + 0.55 * (j / n));
        sparks.light(at, halo * z, day ? k * 0.22 : k, glow);
        sparks.light(at, thread * z, k, core);
      }
      for (let i = 0; i < 3; i++) {
        const along = (clock * 1.4 + i / 3) % 1;
        sparks.light(wand.from.clone().lerp(wand.to, along), pulse * z, wand.much * Math.sin(Math.PI * along), day ? glow : core);
      }
      sparks.light(wand.to, (day ? 0.14 : 0.22) * z, day ? wand.much * 0.5 : wand.much, glow);
      sparks.light(wand.to, 0.09 * z, wand.much, core);
    }
    const at = deliveredAt(cast.fate);
    comet(sparks, this.postman.carry(), screen, win(at - 0.04, at, p), day ? '#5b3fb0' : '#cdbfff', 0.3, core);
    sparks.end();
  }

  /** Frees everything the scene holds, then gives the WebGL context back: a page left and revisited must not keep one. */
  destroy() {
    this.cast?.dispose();
    this.cast = null;
    this.ledger?.destroy();
    this.kit.dispose();
    this.room.dispose();
    this.laptop.dispose();
    this.light.dispose();
    this.follow.dispose();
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
