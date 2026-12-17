/**
 * The How it works floor in 3D, built the way the vizfootprint site's How it works floor is (src/home/floor/scene.ts):
 * clay boards on one floor, the person and the agent from its journey (figure.ts), its land and sky (land.ts), and
 * `draw` puts everything where it is for a point of the story, so it can go backwards. What is on the boards comes
 * from the run it is handed (runs.json): nothing about a run is typed here.
 *
 * The cast: You ask. The agent is the only one who writes the record, and the only one who walks between You, the
 * model, the tools and the record. The model stands in the middle of a ring of tools; it only speaks: its words are
 * dashed cards, never solid, and it never touches the board. The weather station returns a card. The check reads only
 * the board. Every line on the board is a plain sentence (copy.ts · plainLine) built from that entry's values.
 */
import {
  AmbientLight,
  CircleGeometry,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  MeshStandardMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
  Texture,
  type Material,
  type Mesh,
  type Object3D,
} from 'three';
import type { FilmEngine } from '../../stand/live';
import type { ResizeOpts } from '../../stand/stage';
import { MODE_WORDS, REASON_PLAIN, STANDING_WORDS, plainCall, plainReason, plainStanding, plainValues, toolNameOf } from '../copy';
import type { HowRun } from '../types';
import { Figure, type Reach } from './figure';
import { INK, clamp, ease, lerp, paint, win } from './kit';
import { world } from './land';
import { ball, box, clay, put, solid, words, type V } from './models';
import { BOARD, EDGE, Lines, PAPER, board } from './record';
import { DAY, FLY, RING, S, SKY, STANDING_INK, TOOL, X, agentAt, agentZ, fateOf, isDay, landings, lookAt, lookOf, onRing, personAt, ringSpots, stopAt, type HowLabels, type StationLook } from './script';
import { MONO, box as fill, dot, say, sheet, wide, type Pen, type Sheet } from './sheet';

const RIGHT = Math.PI / 2;
const FOV = 26;
const GOLD = '#ffc700';
const VIOLET = '#6747cb';
const DASH = '#7d7a90';
type Act = (p: number, clock: number) => void;
/** 1 between two moments of the story, with a soft way in and out. */
const between = (a: number, b: number, p: number, edge = 0.04) => win(a, a + edge, p) * (1 - win(b - edge, b, p));
const ruler = () => document.createElement('canvas').getContext('2d')!;
/** How wide a reason tag's words may run before they wrap. */
const TAG_MOST = 3.9;
/** Words in lines no wider than `most`, on the floor's scale. */
function wrap(pen: Pen, text: string, size: number, weight: number, most: number) {
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const last = out.at(-1);
    if (last !== undefined && wide(pen, `${last} ${word}`, size, weight) <= most) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out;
}
const field = (run: HowRun, id: string, key: string) => run.entries.find((e) => e.id === id)?.fields.find(([k]) => k === key)?.[1];

export class HowFloor implements FilmEngine<HowLabels> {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 320);
  private readonly sun = new DirectionalLight('#fff3df', 2.5);
  private readonly person = new Figure('you');
  private readonly agent = new Figure('agent');
  private readonly land = world();
  private readonly fog = new Fog(SKY, 30, 120);
  private readonly record = new Group();
  private readonly app = new Group();
  private readonly model = new Group();
  private readonly tool = new Group();
  private readonly acts: Act[] = [];
  private readonly ruler = ruler();
  private cast: { all: Group; lines: Lines; acts: Act[]; run: HowRun } | null = null;
  private labels: HowLabels;
  private day = true;
  private size = { W: 800, H: 500, o: {} as ResizeOpts };
  private motion = { p: 0, clock: 0, going: 0, facing: 1 };

  constructor(canvas: HTMLCanvasElement, labels: HowLabels) {
    this.labels = labels;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    const { scene, sun } = this;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 5;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.04;
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 16, bottom: -12, near: 1, far: 80 });
    scene.add(sun, sun.target, new HemisphereLight('#ffffff', '#cfc2ff', 1.5), new AmbientLight('#ffffff', 0.3), this.person, this.agent);
    scene.add(this.land.all);
    scene.fog = this.fog;
    put(scene, this.record, [X.record, 0, BOARD.z]);
    board(this.record, 'The record', [BOARD.w, BOARD.body], GOLD, INK, 'written by the framework');
    put(scene, this.app, [X.app, 0, -1.6]);
    board(this.app, 'Your app’s plan', [6.2, 4.9], VIOLET);
    put(scene, this.model, [X.model, 0, RING.z]);
    this.booth();
    put(scene, this.tool, [TOOL.x, 0, TOOL.z]);
    this.tool.rotation.y = 0.25;
    this.station();
    this.lens();
    this.play(labels.data);
  }

  /* ── what stays: the model's booth, the weather station, the check's lens ─────────────────── */

  /** The model: a round clay head on a stand. It speaks, and that is all it does. */
  private booth() {
    const room = this.model;
    const shell = clay('#d9d3ee');
    box(room, [2.7, 1.75, 1.7], shell, [0, 0.88, 0], 0.3);
    words(room, 'Model (LLM)', 0.32, [0, 1.1, 0.87], '#3a3550');
    const head = put(room, new Group(), [0, 3.0, 0]);
    ball(head, 1.15, clay('#efeaff'), [0, 0, 0]);
    box(head, [1.55, 0.62, 0.5], paint(INK, { roughness: 0.25 }), [0, 0.05, 0.84], 0.24);
    const glow = paint('#9be7ff', { emissive: '#9be7ff', emissiveIntensity: 0.9 });
    const eyes = [-0.3, 0.3].map((x) => solid(head, new SphereGeometry(0.12, 16, 12), glow, [x, 0.07, 1.08]));
    const halo = solid(head, new TorusGeometry(1.42, 0.07, 10, 48), clay('#b8a9f5'), [0, 0.25, 0]);
    halo.rotation.x = RIGHT * 0.82;
    this.acts.push((p, clock) => {
      const speaks = Math.max(between(S.model + 0.08, S.model + 0.95, p), between(S.answer + 0.34, S.answer + 0.6, p));
      halo.rotation.z = clock * (0.4 + speaks * 2.2);
      head.position.y = 3.0 + Math.sin(clock * 1.3) * 0.05;
      const blink = clock % 4.2 < 0.12 ? 0.15 : 1;
      for (const eye of eyes) eye.scale.set(1, blink * (1 + speaks * Math.abs(Math.sin(clock * 9)) * 0.35), 1);
    });
  }

  /** The tool: a clay weather station. Its cups turn while it runs. */
  private station() {
    const room = this.tool;
    box(room, [2.8, 1.9, 1.4], clay('#16b8a3'), [0, 0.95, 0], 0.26);
    solid(room, new CylinderGeometry(0.09, 0.11, 2.9, 14), clay(PAPER), [0, 3.35, 0]);
    const cups = put(room, new Group(), [0, 4.85, 0]);
    ball(cups, 0.16, clay(PAPER), [0, 0, 0]);
    const cupPaint = clay(GOLD);
    for (let i = 0; i < 3; i++) {
      const arm = put(cups, new Group(), [0, 0, 0]);
      arm.rotation.y = (i * Math.PI * 2) / 3;
      solid(arm, new CylinderGeometry(0.04, 0.04, 0.9, 8), clay(PAPER), [0.45, 0, 0]).rotation.z = RIGHT;
      const cup = solid(arm, new SphereGeometry(0.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), cupPaint, [0.9, 0, 0]);
      cup.rotation.z = RIGHT;
    }
    const vane = put(room, new Group(), [0, 5.3, 0]);
    solid(vane, new CylinderGeometry(0.03, 0.03, 0.5, 8), clay(PAPER), [0, 0, 0]);
    box(vane, [0.9, 0.06, 0.06], clay('#ff5c80'), [0, 0.2, 0], 0.02);
    this.acts.push((p, clock) => {
      const runs = between(S.tool + 0.25, S.tool + 0.45, p);
      cups.rotation.y = clock * (0.5 + runs * 9);
      vane.rotation.y = Math.sin(clock * 0.4) * 0.6;
    });
  }

  /** Another registered tool's station on the ring, named by the run. Offered to the model on every call, never used here. */
  private spare(to: Object3D, deg: number, name: string, look: StationLook) {
    const { x, z } = onRing(deg);
    const room = put(to, new Group(), [x, 0, z]);
    room.rotation.y = Math.atan2(X.model - x, RING.z - z) * 0.35;
    const [base, light, dark] = [clay('#bdb7cc'), clay('#ddd9e6'), clay('#9d97b0')];
    box(room, [2.1, 1.35, 1.15], base, [0, 0.68, 0], 0.24);
    words(room, name, 0.3, [0, 0.95, 0.59], '#4b4560');
    solid(room, new CylinderGeometry(0.08, 0.1, 1.2, 12), light, [0, 1.95, 0]);
    const top = put(room, new Group(), [0, 3.0, 0]);
    if (look === 'search') {
      solid(top, new TorusGeometry(0.42, 0.1, 12, 32), dark, [0, 0.1, 0]);
      solid(top, new CircleGeometry(0.4, 28), new MeshStandardMaterial({ color: '#e8f1ff', transparent: true, opacity: 0.4, depthWrite: false }), [0, 0.1, 0]);
      solid(top, new CylinderGeometry(0.07, 0.08, 0.6, 10), dark, [0.42, -0.36, 0]).rotation.z = Math.PI / 4;
    } else if (look === 'files') {
      for (let i = 0; i < 3; i++) {
        box(top, [1.15, 0.78, 0.08], i === 2 ? light : base, [i * 0.08, i * 0.07, -0.12 + i * 0.12], 0.05);
        box(top, [0.42, 0.14, 0.08], dark, [-0.3 + i * 0.08, 0.43 + i * 0.07, -0.12 + i * 0.12], 0.04);
      }
    } else if (look === 'calendar') {
      box(top, [1.2, 1.0, 0.16], light, [0, 0, 0], 0.08);
      box(top, [1.2, 0.26, 0.2], dark, [0, 0.38, 0], 0.08);
      for (const ring of [-0.3, 0.3]) solid(top, new CylinderGeometry(0.05, 0.05, 0.3, 8), base, [ring, 0.56, 0]);
      for (let i = 0; i < 6; i++) box(top, [0.22, 0.16, 0.04], base, [-0.35 + (i % 3) * 0.35, 0.02 - Math.floor(i / 3) * 0.28, 0.09], 0.03);
    } else if (look === 'notes') {
      box(top, [0.95, 1.15, 0.1], light, [0, 0, 0], 0.05).rotation.z = 0.12;
      for (let i = 0; i < 4; i++) box(top, [0.62, 0.06, 0.04], dark, [0.02 - i * 0.03, 0.3 - i * 0.2, 0.06], 0.02).rotation.z = 0.12;
      solid(top, new CylinderGeometry(0.05, 0.05, 0.9, 10), clay(GOLD), [0.55, -0.05, 0.12]).rotation.z = -0.5;
    } else {
      solid(top, new CylinderGeometry(0.55, 0.55, 0.16, 28), light, [0, 0, 0]).rotation.x = RIGHT;
      solid(top, new TorusGeometry(0.55, 0.07, 10, 28), dark, [0, 0, 0]);
      box(top, [0.08, 0.42, 0.05], dark, [0.1, 0.12, 0.1], 0.02).rotation.z = -0.5;
    }
  }

  private lensAt = { group: new Group() };
  /** The check: a lens that reads the board's lines, and nothing else. */
  private lens() {
    const one = put(this.scene, this.lensAt.group, [0, 0, 0]);
    solid(one, new TorusGeometry(0.78, 0.13, 14, 40), clay(GOLD), [0, 0, 0]);
    const glass = new MeshStandardMaterial({ color: '#cfe8ff', transparent: true, opacity: 0.32, roughness: 0.1, depthWrite: false });
    const disc = solid(one, new CircleGeometry(0.76, 40), glass, [0, 0, 0]);
    disc.castShadow = false;
    const handle = solid(one, new CylinderGeometry(0.1, 0.12, 1.3, 12), clay('#6747cb'), [0.95, -0.95, 0]);
    handle.rotation.z = Math.PI / 4;
  }

  /* ── what changes with the run ─────────────────────────────────────────────────────────────── */

  /** A flat card on a clay slab, or, dashed, with no slab: the model's words are never solid. */
  private card(to: Object3D, [w, h]: readonly [number, number], draw: (pen: Pen) => void, { slab, dashed = false, at = [0, 0, 0] as V }: { slab?: string; dashed?: boolean; at?: V } = {}) {
    const one = put(to, new Group(), at);
    if (slab && !dashed) box(one, [w, h, 0.22], clay(slab), [0, 0, 0], 0.14);
    put(one, sheet(w, h, (pen) => {
      if (dashed) fill(pen, 0.03, 0.03, w - 0.06, h - 0.06, 'rgb(255 255 255 / 72%)', 0.22, DASH);
      draw(pen);
    }, dashed), [0, 0, 0.12]);
    return one;
  }

  /** The model's words: a dashed card with a name on it. */
  private speech(to: Object3D, text: string, mono: boolean) {
    const size = 0.3;
    const w = Math.max(3.4, wide(this.ruler, text, size, 650, mono ? MONO : undefined) + 0.7);
    const h = 1.02;
    return this.card(to, [w, h], (pen) => {
      say(pen, 'the model’s words', 0.32, 0.27, 0.18, DASH, 750, undefined, { italic: true });
      say(pen, text, 0.32, 0.66, size, '#4b4860', 650, w - 0.6, { face: mono ? MONO : undefined });
    }, { dashed: true });
  }

  /** Builds everything that depends on the run. */
  private play(run: HowRun) {
    if (this.cast) this.clear(this.cast.all);
    const all = put(this.scene, new Group(), [0, 0, 0]);
    const acts: Act[] = [];
    const lit = run.reasons.map((reason) => reason.entry);
    const lines = put(this.record, new Lines(run, lit), [0, 0, 0]);
    const landed = landings(run.entries);
    const landOf = (id: string) => landed[run.entries.findIndex((e) => e.id === id)] ?? S.check;
    this.cast = { all, lines, acts, run };

    /* You ask: a solid bubble — the person's own words. */
    const asked = field(run, 'history[0]', 'content') ?? '';
    const bubbleW = wide(this.ruler, `“${asked}”`, 0.36, 750) + 0.8;
    const bubble = this.card(all, [bubbleW, 0.86], (pen) => say(pen, `“${asked}”`, 0.4, 0.44, 0.36, '#ffffff', 750), { slab: '#ff4f7b' });
    acts.push((p, clock) => {
      const much = ease.back(win(S.ask + 0.04, S.ask + 0.12, p)) * (1 - win(S.ask + 0.26, S.ask + 0.32, p));
      bubble.visible = much > 0.01;
      bubble.scale.setScalar(Math.max(0.001, much));
      bubble.position.set(X.you + 1.2, 3.35 + Math.sin(clock * 2.4) * 0.05, 0.5);
    });

    /* Your app's plan: placed when seed runs, before the model answers. One card per field, and your own check. */
    const plan = run.plan;
    if (plan) {
      const checks = run.entries.filter((e) => e.key === 'answerValidation' && e.id !== 'answerValidation');
      const stepFor = (checkId: string) => run.entries.find((e) => e.log === 'final' && e.points === checkId)?.id;
      const [appName, appDecision] = [plan.appCheck.split(':').slice(0, -1).join(':'), plan.appCheck.split(': ').pop() ?? ''];
      const items = [
        ...plan.fields.map((f) => {
          const check = checks.find((e) => e.fields.some(([k, v]) => k === 'id' && v === `${f.key}:${f.algorithm}`));
          return { name: f.key, what: `a ${f.kind} check`, code: f.algorithm, decision: f.decision, reason: REASON_PLAIN[f.reason] ?? f.reason, at: landOf((check && stepFor(check.id)) ?? check?.id ?? ''), app: false };
        }),
        { name: 'Your app’s own check', what: 'written by your app', code: appName, decision: appDecision, reason: '', at: landOf(checks.find((e) => e.from === 'app')?.id ?? ''), app: true },
      ];
      items.forEach((item, i) => {
        const y = 4.15 - i * 1.12;
        const one = this.card(all, [5.6, 1.0], (pen) => {
          fill(pen, 0.12, 0.14, 0.1, 0.72, item.app ? '#7c5cf0' : '#2f74f5', 0.05);
          say(pen, item.name, 0.36, 0.34, 0.3, INK, 800, 3.2);
          const what = say(pen, item.what, 0.36, 0.72, 0.21, '#5a5378', 600, 2.2);
          say(pen, item.code, 0.36 + what + 0.16, 0.73, 0.15, '#8a8799', 500, 3.3 - what, { face: MONO });
        }, { slab: '#efeaff', at: [X.app, y, -1.6 + 0.4] });
        const pass = item.decision === 'checked-pass';
        const label = `${pass ? 'passed' : 'failed'}${item.reason ? ` · ${item.reason}` : ''}`;
        const sw = wide(this.ruler, label, 0.24, 800) + 0.44;
        const stamp = this.card(all, [sw, 0.52], (pen) => say(pen, label, sw / 2, 0.27, 0.24, '#ffffff', 800, undefined, { align: 'center' }), { slab: pass ? '#16a05a' : '#e5484d', at: [X.app + 2.9 - sw / 2, y + 0.3, -1.6 + 0.64] });
        acts.push((p) => {
          const placed = win(S.ask + 0.14 + i * 0.03, S.ask + 0.26 + i * 0.03, p);
          one.visible = placed > 0;
          one.position.y = lerp(y + 3, y, ease.bounce(placed));
          const stamped = ease.back(win(item.at, item.at + 0.05, p));
          stamp.visible = stamped > 0.01;
          stamp.scale.setScalar(Math.max(0.001, lerp(1.8, 1, stamped)) * (stamped > 0.01 ? 1 : 0));
          stamp.rotation.z = -0.08 * stamped;
        });
      });
      const mode = this.card(all, [5.6, 0.5], (pen) => say(pen, MODE_WORDS[plan.mode] ?? `mode: ${plan.mode}`, 0.2, 0.26, 0.22, '#3b2a8f', 750), { at: [X.app, 1.08, -1.6 + 0.38] });
      acts.push((p) => {
        mode.visible = p > S.ask + 0.2;
      });
    } else {
      this.card(all, [5.6, 2.2], (pen) => {
        say(pen, 'No plan in this run', 0.4, 0.62, 0.34, '#4b4860', 800);
        say(pen, 'This app named no fields to check.', 0.4, 1.22, 0.24, '#5a5378', 600, 4.9);
      }, { dashed: true, at: [X.app, 3.2, -1.6 + 0.4] });
    }

    /* What the model sees: put together fresh for each call, and carried over. Not evidence: it is never on the board. */
    const packets = run.calls.slice(0, 2).map((call) => {
      const rows: [string, string, boolean][] = [
        ['Instructions', call.instructionsChars ? `${call.instructionsChars} characters` : 'none set by this app', false],
        ['Messages', `${call.messages.length}`, false],
        ['Tools', call.tools.join(', '), false],
        ['Rules that fire this turn', `opt-in · ${call.activated} here`, true],
      ];
      const [w, label] = [5.6, 2.3];
      return this.card(all, [w, 2.45], (pen) => {
        say(pen, `What the model sees · call ${call.iteration}`, 0.25, 0.3, 0.22, '#34508f', 800, w - 0.5);
        rows.forEach(([k, v, opt], i) => {
          const y = 0.64 + i * 0.44;
          fill(pen, 0.2, y, w - 0.4, 0.38, opt ? null : '#eef2ff', 0.12, opt ? DASH : undefined);
          const named = say(pen, k, 0.34, y + 0.2, 0.19, opt ? DASH : INK, 750, label);
          /* the value takes the rest of the row, so all the tools the call offered fit */
          say(pen, v, w - 0.32, y + 0.2, 0.18, '#5a5378', 600, w - 0.32 - (0.34 + named + 0.3), { align: 'right', face: k === 'Tools' ? undefined : MONO });
        });
      }, { slab: '#dfe9ff' });
    });
    const [CALL1, CALL2] = [S.context, S.answer];
    packets.forEach((one, i) => {
      const start = i ? CALL2 : CALL1;
      /* Call 1 is held up to the model the whole step; call 2 is handed over at once, before the model answers. */
      const hand = i ? 0.26 : 0.88;
      acts.push((p) => {
        const shown = win(start + 0.04, start + 0.1, p) * (1 - win(start + hand + 0.02, start + hand + 0.08, p));
        one.visible = shown > 0.01;
        if (!one.visible) return;
        const handed = ease.inOut(win(start + hand, start + hand + 0.08, p));
        const [ax, az] = [agentAt(p), agentZ(p)];
        one.position.set(lerp(ax + 1.0, X.model, handed), lerp(5.2, 3.0, handed), lerp(az + 0.3, RING.z + 0.6, handed));
        one.scale.setScalar(Math.max(0.001, lerp(0.82, 0.15, handed) * ease.back(shown)));
      });
    });

    /* The model asks for a tool: only words. They are filed later, by the tool-calls stage, as a dashed line. */
    const asksFor = run.entries.find((e) => e.from === 'model')?.fields.find(([k]) => k === 'toolCalls')?.[1] ?? '';
    const request = this.speech(all, plainCall(asksFor), false);
    acts.push((p, clock) => {
      const much = ease.back(win(S.model + 0.1, S.model + 0.2, p)) * (1 - win(S.tool + 0.02, S.tool + 0.1, p));
      request.visible = much > 0.01;
      request.scale.setScalar(Math.max(0.001, much));
      request.position.set(X.model, 5.45 + Math.sin(clock * 2) * 0.05, RING.z + 1.0);
    });

    /* The tool runs and hands back a card. In run c it shows what it checked, and what it did not. */
    const kind = run.tool.kind;
    const name = toolNameOf(run);
    /* The station's name plate, lamps and their labels turn with the station. */
    const front = put(all, new Group(), [TOOL.x, 0, TOOL.z]);
    front.rotation.y = this.tool.rotation.y;
    words(front, name, 0.36, [0, 1.42, 0.71], '#ffffff');
    /* Every other tool the run registered stands on the ring too: offered to the model on each call, not used. */
    const others = [...new Set(run.calls.flatMap((call) => call.tools))].filter((tool) => tool !== name);
    const spots = ringSpots(others.length);
    others.forEach((tool, i) => this.spare(all, spots[i]!, tool, lookOf(tool)));
    const coverage = run.entries.find((e) => e.key === 'coverageDeclared');
    const lampsAt: [string, boolean][] = coverage
      ? [[coverage.fields.find(([k]) => k === 'checked')?.[1] ?? '', true], [coverage.fields.find(([k]) => k === 'notChecked')?.[1] ?? '', false]]
      : [];
    const lamps = lampsAt.map(([name, checked], i) => {
      const x = i ? 0.75 : -0.75;
      const glow = paint(checked ? GOLD : '#5d5a6e', checked ? { emissive: GOLD, emissiveIntensity: 0 } : { roughness: 0.6 });
      const lamp = ball(front, 0.2, glow, [x, 0.72, 0.72]);
      const label = this.card(front, [1.4, 0.62], (pen) => {
        say(pen, checked ? 'checked' : 'not checked', 0.7, 0.18, 0.15, checked ? '#0b6b5e' : '#4b4860', 800, 1.3, { align: 'center' });
        say(pen, name, 0.7, 0.44, 0.17, INK, 750, 1.32, { align: 'center', face: MONO });
      }, { slab: checked ? '#fff6cc' : '#dcd8e8', at: [x, 2.25, 0.85] });
      label.scale.setScalar(0.92);
      return { glow, checked, label, lamp };
    });
    const tint = kind === 'threw' ? ['#fde2e1', '#c2262d', 'the tool failed'] : kind === 'absent' ? ['#ffe9d6', '#b9531a', 'the tool found nothing'] : ['#dff5f0', '#0b6b5e', 'the tool’s result'];
    const said = plainValues(run.tool.text);
    const resultW = Math.max(4.2, wide(this.ruler, said, 0.28, 650) + 0.8);
    const result = this.card(all, [resultW, 1.15], (pen) => {
      say(pen, tint[2]!, 0.35, 0.3, 0.2, tint[1]!, 850);
      say(pen, said, 0.35, 0.74, 0.28, INK, 650, resultW - 0.6);
    }, { slab: tint[0]! });
    acts.push((p, clock) => {
      for (const { glow, checked, label } of lamps) {
        const on = win(S.tool + 0.3, S.tool + 0.36, p);
        if (checked) glow.emissiveIntensity = on * (0.85 + Math.sin(clock * 3) * 0.1);
        label.visible = on > 0.01;
      }
      const shown = ease.back(win(S.tool + 0.32, S.tool + 0.4, p)) * (1 - win(S.tool + 0.95, S.tool + 0.99, p));
      result.visible = shown > 0.01;
      if (!result.visible) return;
      const taken = ease.inOut(win(S.tool + 0.42, S.tool + 0.46, p));
      const [ax, az] = [agentAt(p), agentZ(p)];
      result.position.set(lerp(TOOL.x, ax + 1.7, taken), lerp(6.0, 3.6, taken) + Math.sin(clock * 2) * 0.04, lerp(TOOL.z + 0.7, az + 0.25, taken));
      result.scale.setScalar(Math.max(0.001, shown * lerp(1, 0.78, taken)));
    });

    /* The model answers. In runs a–c the words go out as written; with answer checks on they are held back. */
    const spoken = plainValues(run.answer.text);
    const answer = this.speech(all, spoken, false);
    const answerW = Math.max(3.4, wide(this.ruler, spoken, 0.3, 650) + 0.7);
    const lock = put(all, new Group(), [0, 0, 0]);
    box(lock, [0.62, 0.5, 0.3], clay(GOLD), [0, 0, 0], 0.1);
    solid(lock, new TorusGeometry(0.2, 0.06, 8, 20, Math.PI), clay('#c9c4d6'), [0, 0.25, 0]);
    const lockNote = this.card(lock, [1.5, 0.42], (pen) => say(pen, 'held back', 0.75, 0.22, 0.2, '#57460a', 800, undefined, { align: 'center' }), { slab: '#fff1b8', at: [0, -0.55, 0] });
    lockNote.scale.setScalar(0.9);
    const held = run.answer.heldBack;
    const outAt = held ? (run.withheld ? null : S.check + 0.46) : S.answer + 0.52;
    const gate = put(all, new Group(), [0, 0, 0]);
    for (const x of [-1.9, 1.9]) box(gate, [0.22, 2.2, 0.22], clay('#c9c4d6'), [x, -0.4, 0], 0.08);
    this.card(gate, [4.4, 0.7], (pen) => say(pen, 'withheld', 2.2, 0.36, 0.34, '#ffffff', 850, undefined, { align: 'center' }), { slab: '#e5484d', at: [0, 0.2, 0] });
    acts.push((p, clock) => {
      const spoken = ease.back(win(S.answer + 0.36, S.answer + 0.44, p));
      answer.visible = spoken > 0.01;
      const home = new Vector3(X.model, 5.45 + Math.sin(clock * 2) * 0.05, RING.z + 1.0);
      const you = new Vector3(personAt() + 0.2, 3.55, 0.7);
      const go = outAt === null ? 0 : ease.inOut(win(outAt, outAt + 0.2, p));
      const at = home.clone().lerp(you, go);
      at.y += Math.sin(Math.PI * go) * 5.2;
      answer.position.copy(at);
      answer.scale.setScalar(Math.max(0.001, spoken * lerp(1, 0.82, go)));
      const locked = held ? win(S.answer + 0.48, S.answer + 0.53, p) * (outAt === null ? 1 : 1 - win(outAt - 0.04, outAt, p)) : 0;
      lock.visible = locked > 0.01;
      lock.scale.setScalar(Math.max(0.001, ease.back(locked)));
      lock.position.set(X.model + answerW / 2 + 0.55, 5.55, RING.z + 1.2);
      const shut = run.withheld ? ease.bounce(win(S.check + 0.46, S.check + 0.54, p)) : 0;
      gate.visible = shut > 0.01;
      gate.position.set(X.model, lerp(10, 5.3, shut), RING.z + 1.6);
      (answer.children.at(-1) as Sheet).material.opacity = run.withheld ? 1 - shut * 0.45 : 1;
    });

    /* The check: the lens reads the board, then the standing lands, and each reason points at its line. */
    const word = (STANDING_WORDS[run.standing] ?? run.standing).toUpperCase();
    const ink = STANDING_INK[run.standing] ?? '#55556a';
    const plain = plainStanding(run);
    const code = `${run.withheld && run.liveStanding === null ? 'from the saved recording · ' : ''}standing: ${run.standing}`;
    const stampW = Math.max(wide(this.ruler, word, 0.6, 900), wide(this.ruler, plain, 0.24, 700), wide(this.ruler, code, 0.15, 500, MONO)) + 0.9;
    const stamp = this.card(all, [stampW, 1.76], (pen) => {
      pen.beginPath();
      pen.roundRect(0.08, 0.08, stampW - 0.16, 1.6, 0.22);
      pen.strokeStyle = ink;
      pen.lineWidth = 0.07;
      pen.stroke();
      say(pen, word, stampW / 2, 0.56, 0.6, ink, 900, undefined, { align: 'center' });
      say(pen, plain, stampW / 2, 1.06, 0.24, '#3b3752', 700, undefined, { align: 'center' });
      say(pen, code, stampW / 2, 1.42, 0.15, '#8a8799', 500, undefined, { align: 'center', face: MONO });
    }, { slab: '#fffaf0' });
    /* Each reason is a tag beside the line it points at: its plain words, wrapped short so it stays clear of the
       weather station and inside a phone's view, and its code below, quietly. Two on one line stack downwards. */
    const below = new Map<string, number>();
    const tags = run.reasons.map((reason, i) => {
      const said = wrap(this.ruler, plainReason(reason.reason, run), 0.24, 800, TAG_MOST);
      const w = Math.max(...said.map((line) => wide(this.ruler, line, 0.24, 800)), wide(this.ruler, reason.reason, 0.14, 500, MONO)) + 0.78;
      const h = 0.2 + said.length * 0.32 + 0.24;
      const one = this.card(all, [w, h], (pen) => {
        dot(pen, 0.27, 0.27, 0.09, INK);
        said.forEach((line, k) => say(pen, line, 0.48, 0.27 + k * 0.32, 0.24, INK, 800));
        say(pen, reason.reason, 0.48, h - 0.2, 0.14, '#6b5a12', 500, undefined, { face: MONO });
      }, { slab: GOLD });
      const arrow = solid(all, new CylinderGeometry(0.0, 0.12, 0.34, 12), clay(GOLD), [0, 0, 0]);
      arrow.rotation.z = RIGHT;
      const line = lines.heightOf(reason.entry) ?? 4;
      const drop = below.get(reason.entry) ?? 0;
      below.set(reason.entry, drop + h + 0.08);
      /* the tag's first line sits level with its line on the board */
      return { one, arrow, y: line - drop - (h / 2 - 0.27), at: line - drop, w, i };
    });
    acts.push((p) => {
      const landed = ease.bounce(win(S.check + 0.31, S.check + 0.4, p));
      stamp.visible = landed > 0.01;
      stamp.position.set(X.record + BOARD.w / 2 - stampW / 2 - 0.2, lerp(EDGE.top + 5, EDGE.top + 0.95, landed), BOARD.z + 0.5);
      stamp.rotation.z = -0.05 * landed;
      for (const { one, arrow, y, at, w, i } of tags) {
        const out = ease.back(win(S.check + 0.3 + i * 0.02, S.check + 0.35 + i * 0.02, p));
        one.visible = arrow.visible = out > 0.01;
        one.scale.setScalar(Math.max(0.001, out));
        one.position.set(EDGE.right + 0.55 + w / 2, y, BOARD.z + 0.55);
        arrow.position.set(EDGE.right + 0.32, at, BOARD.z + 0.55);
        arrow.scale.setScalar(Math.max(0.001, out));
      }
    });

    this.labels = { run: this.labels.run, data: run };
  }

  /** Frees what a run built. */
  private clear(all: Group) {
    this.cast?.lines.dispose();
    this.cast?.lines.removeFromParent();
    this.cast?.lines.clear();
    const free = (part: Object3D) => {
      const mesh = part as Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      for (const m of [mesh.material ?? []].flat() as Material[]) {
        (m as MeshStandardMaterial & { map?: { dispose(): void } }).map?.dispose();
        m.dispose();
      }
    };
    all.traverse(free);
    all.removeFromParent();
  }

  /* ── the engine's side of the film ─────────────────────────────────────────────────────────── */

  setLabels(labels: HowLabels) {
    const changed = labels.data !== this.cast?.run;
    this.labels = labels;
    if (changed) this.play(labels.data);
  }

  readPalette() {
    this.day = isDay();
  }

  resize(W: number, H: number, dpr: number, o: ResizeOpts = {}) {
    this.size = { W, H, o };
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(W, H, false);
    this.camera.aspect = W / H;
    this.camera.updateProjectionMatrix();
  }

  /** Frees everything the scene holds, then gives the WebGL context back: a page left and revisited must not keep one. */
  destroy() {
    if (this.cast) this.clear(this.cast.all);
    this.scene.traverse((node) => {
      const mesh = node as Mesh;
      mesh.geometry?.dispose();
      const materials: Material[] = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const material of materials) {
        for (const value of Object.values(material)) if (value instanceof Texture) value.dispose();
        material.dispose();
      }
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  draw(t: number, clock: number) {
    const p = stopAt(t);
    this.frame(p, clock);
    const { day } = this;
    this.fog.color.set(day ? DAY : SKY); // the far land fades into whichever sky the page wears
    for (const act of this.acts) act(p, clock);
    for (const act of this.cast?.acts ?? []) act(p, clock);
    this.write(p);
    this.people(p, clock);
    this.renderer.render(this.scene, this.camera);
  }

  /** The camera: what to look at for this point of the story, fitted into the room the words leave free. */
  private frame(p: number, clock: number) {
    const { W, H, o } = this.size;
    const portrait = !!o.portrait;
    const still = !!o.still;
    /* The free room: right of the card on a wide screen, under it on a phone. */
    const left = still || portrait ? 0 : (o.gutter ?? 24) * 1.5 + (o.capW ?? 0);
    const top = still ? 0 : (o.head ?? 0) + (portrait ? (o.capZone ?? 0) + 44 : 0);
    const bottom = still ? H : H - (o.rail ?? 54);
    const [fw, fh] = [Math.max(120, W - left), Math.max(120, bottom - top)];
    const { x, wide: across, tall, z, lift } = lookAt(p, portrait || W / H < 1, this.cast ? fateOf(this.cast.run) : 'out');
    let unit = across / fw;
    unit = Math.max(unit, (portrait ? tall + 0.6 : tall) / fh);
    const high = H * unit;
    const far = high / (2 * Math.tan((FOV * Math.PI) / 360));
    /* on a phone there is room above: keep what is looked at in the middle of it */
    const middle = portrait ? Math.min(fh * unit * 0.36, tall * 0.6) : fh * unit * 0.36;
    const to = new Vector3(x, middle, z);
    this.camera.position.set(to.x + Math.sin(clock * 0.35) * far * 0.01 - far * 0.03, to.y + far * lift, z + far);
    this.camera.lookAt(to);
    this.camera.setViewOffset(W, H, -(left + fw / 2 - W / 2), -(top + fh / 2 - H / 2), W, H);
    this.camera.updateMatrixWorld();
    this.land.draw(x, clock, 0, this.day);
    [this.fog.near, this.fog.far] = [far + 8, far + 90];
    this.sun.position.set(x - 7, 18, 15);
    this.sun.target.position.set(x, 1, z);
  }

  /** Where the agent's writing hand is, in the board's own space. */
  private hand(p: number) {
    const ax = agentAt(p);
    const side = ax < X.record ? 1 : -1;
    return { x: ax + side * 0.55 - X.record, y: 1.55, z: agentZ(p) + 0.2 - BOARD.z };
  }

  /** The lines land as the agent writes them; at the check, the lens reads them and the ones it points at light up. */
  private write(p: number) {
    const cast = this.cast;
    if (!cast) return;
    cast.lines.draw(p, this.hand(p), win(S.check + 0.28, S.check + 0.33, p));
    const lens = this.lensAt.group;
    const out = ease.back(win(S.check + 0.02, S.check + 0.06, p)) * (1 - win(S.check + 0.29, S.check + 0.33, p));
    lens.visible = out > 0.01;
    if (!lens.visible) return;
    const n = Math.max(1, cast.lines.lines.length - 1);
    const read = win(S.check + 0.06, S.check + 0.28, p) * n;
    const row = Math.floor(read);
    const along = read - row;
    lens.scale.setScalar(Math.max(0.001, out));
    lens.position.set(X.record + lerp(-BOARD.w / 2 + 1.2, BOARD.w / 2 - 1.2, row % 2 ? 1 - along : along), (cast.lines.heightOf(cast.lines.lines[Math.min(row, n)]!.entry.id) ?? 4) - along * 0.58, BOARD.z + 1.05);
  }

  private people(p: number, clock: number) {
    const m = this.motion;
    const dt = clock - m.clock;
    if (dt > 0 && dt < 0.5) {
      const speed = (p - m.p) / dt;
      if (Math.abs(speed) > 0.02) m.facing = clamp(m.facing + Math.sign(speed) * dt * 7, -1, 1);
      m.going += (clamp(Math.abs(speed) * 30) - m.going) * (1 - Math.exp(-dt * 10));
    } else m.going = 0;
    [m.p, m.clock] = [p, clock];

    const cast = this.cast;
    const choose = (...all: (Reach | null)[]) => all.filter((r): r is Reach => !!r && r.much > 0.001).sort((a, b) => b.much - a.much)[0] ?? null;
    const near = (from: number, to: number) => between(from, to, p, 0.03);

    /* the agent: it walks on the floor in two directions, and faces where it goes, or what it is busy with */
    const [ax, az] = [agentAt(p), agentZ(p)];
    const [vx, vz] = [(agentAt(p + 0.004) - agentAt(p - 0.004)) / 0.008, (agentZ(p + 0.004) - agentZ(p - 0.004)) / 0.008];
    const speed = Math.hypot(vx, vz);
    const walks = speed > 0.03 ? clamp(m.going) * Math.abs(m.facing) * clamp(speed / 30 + 0.3) : 0;
    const back = m.facing < 0 ? -1 : 1;
    const heading = Math.atan2(vx * back, vz * back);
    /* at rest it faces what it is busy with: the station, the model, or (turned part way) the board */
    const at = (x: number, z: number) => Math.atan2(x - ax, z - az);
    const rest = Math.hypot(ax - TOOL.x, az - TOOL.z) < 2.6 ? at(TOOL.x, TOOL.z) : ax > X.model - 3 ? at(X.model, RING.z) : 0.72 * Math.sign(X.record - ax);
    const turnTo = (from: number, to: number, u: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * u;
    const writing = Math.max(0, ...(cast?.lines.lines ?? []).map(({ when }) => between(when - 0.03, when + FLY, p, 0.02)));
    const side = ax < X.record ? 1 : -1;
    const carry = Math.max(near(S.context + 0.04, S.context + 0.92), near(S.answer + 0.04, S.answer + 0.3), near(S.tool + 0.42, S.tool + 0.6));
    const chest = { to: new Vector3(ax + 0.15, 1.75, az + 0.5), much: carry };
    const toBoard = { to: new Vector3(ax + side * 1.2, 1.75, az - 0.65), much: writing };
    this.agent.pose({
      at: new Vector3(ax, 0.07, az), turn: turnTo(rest, heading, clamp(walks * 1.5)), step: ((ax + az) / 1.2) * back, stride: 1.2 * walks, air: 0, crouch: 0, sit: 0, lean: 0,
      tilt: 0, look: [0.08 * side, 0.08], hands: [choose(chest, side < 0 ? toBoard : null), choose(chest, side > 0 ? toBoard : null)], clock: clock + 0.6, size: 1.2,
    });

    /* You */
    const px = personAt();
    const asks = near(S.ask + 0.02, S.ask + 0.3);
    const run = cast?.run;
    const gets = run ? (run.answer.heldBack ? (run.withheld ? 0 : win(S.check + 0.6, S.check + 0.68, p)) : win(S.answer + 0.66, S.answer + 0.72, p)) : 0;
    const holds = { to: new Vector3(px + 0.2, 2.6, 1.3), much: gets };
    this.person.pose({
      at: new Vector3(px, 0.07, 0.75), turn: 0.42, step: 0, stride: 0, air: 0, crouch: 0, sit: 0, lean: 0, tilt: Math.sin(clock * 1.7) * 0.02,
      look: [0.2, 0.12 + gets * 0.1], hands: [choose(holds), choose(holds, { to: new Vector3(px + 0.8, 2.05, 1.0), much: asks })], clock, size: 1.2,
    });
  }
}
