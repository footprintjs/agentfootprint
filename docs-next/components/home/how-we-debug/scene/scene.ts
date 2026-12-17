/**
 * The How we debug floor in 3D: the How it works floor (the clay pieces in components/home/clay/), after the run. The
 * record board is full, the agent stands still, and You walk back from the wrong answer, one read of the saved
 * recording at a time: who wrote the answer, what the model saw, where its last line was born, what the tool did, and
 * the library's own account. `draw` puts everything where it is for a point of the story, so it can go backwards.
 * Every word on a card comes from walk.json (the read tools' real answers) through copy.ts.
 */
import {
  AmbientLight,
  CatmullRomCurve3,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  Texture,
  TubeGeometry,
  Vector3,
  WebGLRenderer,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from 'three';
import { frame } from '../../clay/camera';
import { card, lens, modelBooth, ruler, spareStation, speech, weatherStation, wrap } from '../../clay/cast';
import { Figure, type Reach } from '../../clay/figure';
import { DASH, DAY, GOLD, RING, SKY, TOOL, X, isDay, lookOf, ringSpots } from '../../clay/floor';
import { Gait, turnTo } from '../../clay/gait';
import { INK, clamp, ease, lerp, paint, win } from '../../clay/kit';
import { world } from '../../clay/land';
import { between } from '../../clay/math';
import { box, clay, put, solid, words, type V } from '../../clay/models';
import { BOARD, EDGE, Lines, board } from '../../clay/record';
import { MONO, box as fill, dot, say, wide, type Pen } from '../../clay/sheet';
import type { FilmEngine } from '../../stand/live';
import type { ResizeOpts } from '../../stand/stage';
import { GAP_PLAIN, MORE, ROLE_WORDS, ordinal, rowsOf } from '../copy';
import { plainCall, plainValues } from '../../clay/words';
import type { DebugWalk } from '../types';
import { ACCOUNT, S, agentAt, agentZ, lookAt, stopAt, youAt, youZ, type DebugLabels } from './script';

const FOV = 26;
const RED = '#e5484d';
const ORANGE = '#ff8a5c';
type Act = (p: number, clock: number) => void;
/** How wide a tag's words may run before they wrap. */
const TAG_MOST = 5.2;
/** Points along a soft arc from one place to another, `high` above the straight line at its middle. */
const arc = ([ax, ay, az]: V, [bx, by, bz]: V, high: number, n = 14): V[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return [lerp(ax, bx, t), lerp(ay, by, t) + Math.sin(Math.PI * t) * high, lerp(az, bz, t)] as const;
  });

/** Shows a piece from `from` on, popping in; hides it again at `to` when given. */
function pop(one: Object3D, p: number, from: number, to = 1e9, took = 0.07) {
  const much = ease.back(win(from, from + took, p)) * (1 - win(to - 0.05, to, p));
  one.visible = much > 0.01;
  one.scale.setScalar(Math.max(0.001, much));
  return much;
}

export class DebugFloor implements FilmEngine<DebugLabels> {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 320);
  private readonly sun = new DirectionalLight('#fff3df', 2.5);
  private readonly person = new Figure('you');
  private readonly agent = new Figure('agent');
  private readonly land = world();
  private readonly fog = new Fog(SKY, 30, 120);
  private readonly record = new Group();
  private readonly account = new Group();
  private readonly model = new Group();
  private readonly tool = new Group();
  private readonly lensAt: Object3D;
  private readonly gait = new Gait();
  private readonly acts: Act[] = [];
  private cast: { all: Group; lines: Lines; acts: Act[]; walk: DebugWalk; lensAt: (p: number) => { x: number; y: number; much: number } } | null = null;
  private day = true;
  private size = { W: 800, H: 500, o: {} as ResizeOpts };

  constructor(canvas: HTMLCanvasElement, labels: DebugLabels) {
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
    board(this.record, 'The record', [BOARD.w, BOARD.body], GOLD, INK, 'saved, read back from JSON');
    put(scene, this.account, [ACCOUNT.x, 0, ACCOUNT.z]);
    board(this.account, 'Explain this answer', [ACCOUNT.w, ACCOUNT.h], '#3b3752', '#ffffff', 'read from the record');
    put(scene, this.model, [X.model, 0, RING.z]);
    const booth = modelBooth(this.model);
    put(scene, this.tool, [TOOL.x, 0, TOOL.z]);
    this.tool.rotation.y = 0.25;
    const station = weatherStation(this.tool);
    /* Nothing runs while you read. Only a rerun (stop 7) makes the model speak and the tool turn again. The account's
       board is put up when it is asked for (stop 6). */
    this.acts.push((p, clock) => {
      pop(this.account, p, S.explain + 0.02, 1e9, 0.1);
      const again = between(S.more + 0.36, S.more + 0.8, p);
      booth.draw(clock, again);
      station.draw(clock, between(S.more + 0.46, S.more + 0.62, p));
    });
    this.lensAt = lens(scene);
    this.play(labels.data);
  }

  /** A gold tag beside a line of the board: its plain words, wrapped short, and the read that gave them, quietly. */
  private tag(to: Object3D, text: string, code: string) {
    const said = wrap(text, 0.3, 800, TAG_MOST);
    const w = Math.max(...said.map((line) => wide(ruler(), line, 0.3, 800)), wide(ruler(), code, 0.18, 600, MONO)) + 0.8;
    const h = 0.24 + said.length * 0.38 + 0.3;
    const one = card(to, [w, h], (pen) => {
      dot(pen, 0.28, 0.32, 0.1, INK);
      said.forEach((line, k) => say(pen, line, 0.5, 0.32 + k * 0.38, 0.3, INK, 800));
      say(pen, code, 0.5, h - 0.24, 0.18, '#5c4a08', 600, undefined, { face: MONO });
    }, { slab: GOLD });
    const arrow = solid(to, new CylinderGeometry(0.0, 0.12, 0.34, 12), clay(GOLD), [0, 0, 0]);
    arrow.rotation.z = Math.PI / 2;
    return { one, arrow, w, h };
  }

  /** A gold thread through these points. `draw` grows it from its start: 0 none, 1 all of it. */
  private thread(to: Object3D, points: readonly V[]) {
    const curve = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)));
    const shape = new TubeGeometry(curve, 96, 0.055, 8, false);
    const mesh = solid(to, shape, paint(GOLD, { emissive: GOLD, emissiveIntensity: 0.35, roughness: 0.5 }), [0, 0, 0]);
    mesh.castShadow = false;
    const all = shape.index?.count ?? 0;
    return (much: number) => {
      mesh.visible = much > 0.005;
      shape.setDrawRange(0, Math.floor((all * clamp(much)) / 6) * 6);
    };
  }

  /** Builds everything that depends on the walk. */
  private play(walk: DebugWalk) {
    if (this.cast) this.clear(this.cast.all);
    const all = put(this.scene, new Group(), [0, 0, 0]);
    const acts: Act[] = [];
    const lines = put(this.record, new Lines(rowsOf(walk)), [0, 0, 0]);
    const answerId = walk.board.at(-1)!.id;
    const toolLine = walk.board.find((line) => line.from === 'tool' && line.value === walk.born.line)?.id ?? '';
    const yOf = (id: string) => lines.heightOf(id) ?? 5;

    /* The weather station's name plate turns with it; every other tool the run registered stands on the ring too. */
    const front = put(all, new Group(), [TOOL.x, 0, TOOL.z]);
    front.rotation.y = this.tool.rotation.y;
    words(front, walk.tool.toolName, 0.36, [0, 1.42, 0.71], '#ffffff');
    const others = walk.tools.filter((name) => name !== walk.tool.toolName);
    const spots = ringSpots(others.length);
    others.forEach((name, i) => spareStation(all, spots[i]!, name, lookOf(name)));

    /* 1. The wrong answer: the model's words fly to You. You can see they are wrong. */
    const answer = speech(all, walk.answer, false);
    const wrong = card(all, [1.7, 0.56], (pen) => say(pen, 'wrong', 0.85, 0.29, 0.3, '#ffffff', 850, undefined, { align: 'center' }), { slab: RED });
    acts.push((p, clock) => {
      const much = pop(answer, p, S.wrong + 0.04, S.who + 0.12);
      const marked = pop(wrong, p, S.wrong + 0.56, S.who + 0.12);
      if (!answer.visible) return;
      const home = new Vector3(X.model, 5.45 + Math.sin(clock * 2) * 0.05, RING.z + 1.0);
      const you = new Vector3(X.you + 1.3, 3.65, 0.8);
      const go = ease.inOut(win(S.wrong + 0.2, S.wrong + 0.46, p));
      const at = home.clone().lerp(you, go);
      at.y += Math.sin(Math.PI * go) * 5.2;
      answer.position.copy(at);
      answer.scale.setScalar(Math.max(0.001, much * lerp(1, 0.86, go)));
      wrong.position.set(at.x + 1.5, at.y + 0.62, at.z + 0.3);
      wrong.rotation.z = -0.12 * marked;
    });

    /* 2. Who wrote this answer? A tag at the answer's line, and a thread from it to the model, who wrote it. */
    const who = this.tag(all, `Written by the model’s ${ordinal(walk.who.callNumber)} call`, `who_wrote → ${walk.who.runtimeStageId}`);
    const whoY = yOf(answerId) - (who.h / 2 - 0.32);
    const whoX = EDGE.right + 0.55 + who.w / 2;
    who.one.position.set(whoX, whoY, BOARD.z + 0.55);
    who.arrow.position.set(EDGE.right + 0.32, yOf(answerId), BOARD.z + 0.55);
    const halo = box(this.record, [BOARD.w - 0.3, 0.66, 0.12], paint(GOLD, { emissive: GOLD, emissiveIntensity: 0.4 }), [0, yOf(answerId), 0.3], 0.1);
    const whoStart: V = [EDGE.right + 0.55 + who.w + 0.05, whoY, BOARD.z + 0.55];
    const whoThread = this.thread(all, arc(whoStart, [X.model - 0.8, 4.2, RING.z + 0.7], 2.6));
    const chip = card(all, [2.9, 0.5], (pen) => say(pen, `call ${walk.who.callNumber} of ${walk.who.calls}`, 1.45, 0.26, 0.24, '#ffffff', 800, undefined, { align: 'center' }), { slab: '#4f4a6b', at: [X.model + 0.3, 5.1, RING.z + 0.9] });
    acts.push((p) => {
      pop(who.one, p, S.who + 0.24);
      pop(who.arrow, p, S.who + 0.24);
      const lit = win(S.who + 0.18, S.who + 0.24, p);
      halo.visible = lit > 0.01;
      halo.scale.setScalar(Math.max(0.001, lit));
      /* it has done its job once the next line is traced: it winds back as the tool's thread grows */
      whoThread(win(S.who + 0.3, S.who + 0.62, p) * (1 - win(S.born + 0.3, S.born + 0.44, p)));
      pop(chip, p, S.who + 0.6, S.saw + 0.06);
    });

    /* 3. What did the model see? That call's messages as sent, the last one lit, and what the rebuild cannot prove. */
    const seen = this.served(all, walk);
    acts.push((p) => {
      const much = pop(seen, p, S.saw + 0.1, S.born);
      seen.position.set(X.model - 1.2, 5.95, RING.z + 2.7);
      seen.scale.setScalar(Math.max(0.001, much * 0.8));
    });

    /* 4. Where did that line come from? The tool's line lights, a tag says where it was born, a thread runs to the station. */
    const born = this.tag(all, `Born at the tool step, recorded ${walk.born.how.includes('exact') ? 'exactly' : walk.born.how}`, `backtrack → ${walk.born.runtimeStageId} · ${walk.born.verb}`);
    const bornY = yOf(toolLine) + (born.h / 2 - 0.32) + 0.14;
    born.one.position.set(EDGE.right + 0.55 + born.w / 2, bornY, BOARD.z + 0.62);
    born.arrow.position.set(EDGE.right + 0.32, yOf(toolLine), BOARD.z + 0.62);
    const bornStart: V = [EDGE.right + 0.55 + born.w + 0.05, bornY, BOARD.z + 0.6];
    const bornThread = this.thread(all, arc(bornStart, [TOOL.x, 5.05, TOOL.z + 0.15], 1.4));
    acts.push((p) => {
      pop(born.one, p, S.born + 0.26);
      pop(born.arrow, p, S.born + 0.26);
      bornThread(win(S.born + 0.44, S.born + 0.74, p));
    });

    /* 5. What did the tool do? What went in, what came out; where the record points; and the inside of the tool, dark. */
    const asked = speech(all, `asked for: ${plainValues(walk.tool.proposed)}`, false);
    asked.position.set(TOOL.x - 3.6, 4.4, TOOL.z + 1.2);
    const said = plainValues(JSON.parse(walk.tool.result) as string);
    const outW = Math.max(4.4, wide(ruler(), said, 0.28, 700) + 0.8);
    /* what it read from: the station, in red, where the answer says so */
    const cut = said.indexOf(`station ${walk.bug.station}`);
    const out = card(all, [outW, 1.15], (pen) => {
      say(pen, 'the tool answered', 0.35, 0.3, 0.2, '#0b6b5e', 850);
      const lead = cut < 0 ? said : said.slice(0, cut);
      const first = say(pen, lead, 0.35, 0.76, 0.28, INK, 700, outW - 0.6);
      if (cut >= 0) say(pen, said.slice(cut), 0.35 + first, 0.76, 0.28, RED, 850);
    }, { slab: '#dff5f0', at: [TOOL.x + outW / 2 - 0.4, 6.45, TOOL.z + 1.0] });
    const cause = card(all, [4.6, 0.62], (pen) => say(pen, 'the record points at the tool', 2.3, 0.32, 0.28, '#ffffff', 850, undefined, { align: 'center' }), { slab: RED, at: [TOOL.x - 1.4, 7.75, TOOL.z + 1.0] });
    const cover = put(all, new Group(), [TOOL.x, 0, TOOL.z]);
    cover.rotation.y = this.tool.rotation.y;
    box(cover, [3.06, 2.12, 1.66], paint('#241f3a', { roughness: 0.9 }), [0, 1.06, 0], 0.28);
    words(cover, 'inside: not traced', 0.27, [0, 1.15, 0.85], '#d9d3ee');
    acts.push((p) => {
      /* the in and out cards and the pointer stand down when the next stop needs the room */
      pop(asked, p, S.tool + 0.12, S.more + 0.08);
      pop(out, p, S.tool + 0.24, S.more + 0.08);
      const dark = ease.inOut(win(S.tool + 0.48, S.tool + 0.58, p));
      cover.visible = dark > 0.01;
      cover.scale.set(1, Math.max(0.001, dark), 1);
      pop(cause, p, S.tool + 0.66, S.more + 0.08);
      cause.rotation.z = -0.06;
    });

    /* 6. Explain this answer: the library's account, row by row, onto its own board. Two rows light. */
    const rows = this.accountRows(walk);
    acts.push((p) => {
      rows.forEach(({ one, lit }, i) => {
        pop(one, p, S.explain + 0.12 + i * 0.035);
        if (lit) {
          const on = win(S.explain + 0.48, S.explain + 0.56, p);
          lit.visible = on > 0.01;
          lit.scale.set(Math.max(0.001, on), 1, 1);
        }
      });
    });

    /* 7. When you need more: two tools that do more than read. One of them runs the agent again. */
    MORE.forEach((more, i) => {
      const one = this.moreCard(all, more);
      acts.push((p) => {
        pop(one, p, S.more + 0.12 + i * 0.08);
        one.position.set(X.model - 1.6, 8.6 - i * 2.95, RING.z + 2.4);
      });
    });

    /* The lens reads a line: the answer's at stop 2, the tool's at stop 4. */
    const lensAt = (p: number) => {
      const reading = [
        [S.who + 0.04, S.who + 0.22, answerId],
        [S.born + 0.06, S.born + 0.3, toolLine],
      ] as const;
      for (const [a, b, id] of reading) {
        const much = ease.back(win(a, a + 0.04, p)) * (1 - win(b - 0.02, b + 0.02, p));
        if (much > 0.01) return { x: X.record + lerp(-BOARD.w / 2 + 1.4, BOARD.w / 2 - 1.4, win(a + 0.03, b - 0.02, p)), y: yOf(id) - 0.3, much };
      }
      return { x: 0, y: 0, much: 0 };
    };
    this.cast = { all, lines, acts, walk, lensAt };
    this.lit = { tool: toolLine };
  }

  private lit = { tool: '' };

  /** The card `servedAt` rebuilds: the call's messages as sent, the tools it offered, and its honest gaps. */
  private served(to: Object3D, walk: DebugWalk) {
    const w = 7.4;
    const rows: [string, string][] = walk.saw.messages.map((m) => [ROLE_WORDS[m.role] ?? m.role, m.role === 'assistant' ? plainCall(m.text) : m.text]);
    rows.push(['Tools offered', walk.saw.toolsOffered.join(', ')]);
    const gaps = walk.saw.gaps.map((g) => wrap(GAP_PLAIN[g.gap] ?? g.gap, 0.19, 600, w - 1.0));
    const gapLines = gaps.reduce((n, g) => n + g.length, 0);
    const label = 2.1;
    const h = 0.62 + rows.length * 0.46 + 0.5 + gapLines * 0.27 + 0.3;
    return card(to, [w, h], (pen: Pen) => {
      say(pen, `What the model saw · its ${ordinal(walk.saw.epoch)} call`, 0.25, 0.32, 0.24, '#34508f', 800, w - 0.5);
      rows.forEach(([k, v], i) => {
        const y = 0.62 + i * 0.46;
        const last = i === walk.saw.messages.length - 1;
        fill(pen, 0.2, y, w - 0.4, 0.4, last ? '#ffe27a' : '#eef2ff', 0.12);
        say(pen, k, 0.34, y + 0.21, 0.19, INK, 750, label);
        say(pen, v, label + 0.4, y + 0.21, 0.2, '#3b3752', last ? 750 : 600, w - label - 0.7, { face: k === 'Tools offered' ? undefined : MONO });
      });
      let y = 0.62 + rows.length * 0.46 + 0.12;
      fill(pen, 0.2, y, w - 0.4, h - y - 0.18, null, 0.12, DASH);
      say(pen, 'What this cannot prove', 0.4, y + 0.24, 0.19, '#5a5378', 800, undefined, { italic: true });
      y += 0.5;
      for (const lines of gaps) {
        lines.forEach((line, k) => say(pen, `${k ? '  ' : '· '}${line}`, 0.4, y + k * 0.27, 0.19, '#4b4860', 600));
        y += lines.length * 0.27;
      }
    }, { slab: '#dfe9ff' });
  }

  /** The account's rows on the account board, each as its own strip, so they can print one by one. */
  private accountRows(walk: DebugWalk) {
    const inner = ACCOUNT.w - 0.6;
    const label = 2.05;
    const most = inner - label - 0.35;
    let top = 0.75 + ACCOUNT.h - 0.85 - 0.35;
    return walk.account.rows.map((row) => {
      const text = wrap(row.lines.map((line) => line.text).join(' '), 0.2, 600, most);
      const h = 0.18 + text.length * 0.28;
      const lit = row.id === 'found' || row.id === 'how-sure';
      const y = top - h / 2;
      top -= h + 0.12;
      const one = card(this.account, [inner, h], (pen) => {
        say(pen, row.heading, 0.12, 0.23, 0.21, INK, 800, label - 0.1);
        text.forEach((line, k) => say(pen, line, label + 0.2, 0.23 + k * 0.28, 0.2, '#3b3752', lit ? 700 : 600));
      }, { at: [0, y, 0.3] });
      const glow = lit ? box(this.account, [inner + 0.12, h + 0.06, 0.1], paint(GOLD, { emissive: GOLD, emissiveIntensity: 0.25 }), [0, y, 0.3], 0.08) : null;
      return { one, lit: glow };
    });
  }

  /** One of the two tools that do more than read: what it does, its name, and what it needs. */
  private moreCard(to: Object3D, more: (typeof MORE)[number]) {
    const w = 6.6;
    const rows = Math.ceil(more.marks.length / 2);
    const h = 1.6 + rows * 0.42;
    return card(to, [w, h], (pen) => {
      fill(pen, 0.22, 0.2, wide(pen, 'not a pure read', 0.17, 800) + 0.36, 0.34, ORANGE, 0.17);
      say(pen, 'not a pure read', 0.4, 0.37, 0.17, INK, 800);
      say(pen, more.plain, 0.25, 0.86, 0.27, INK, 800, w - 0.5);
      say(pen, more.name, 0.25, 1.22, 0.17, '#6b6585', 500, undefined, { face: MONO });
      /* what it needs, two to a row */
      let x = 0.22;
      more.marks.forEach((mark, i) => {
        if (i % 2 === 0) x = 0.22;
        const y = 1.52 + Math.floor(i / 2) * 0.42;
        const mw = wide(pen, mark, 0.16, 750) + 0.3;
        fill(pen, x, y, mw, 0.32, null, 0.16, '#8a6a3a');
        say(pen, mark, x + 0.15, y + 0.16, 0.16, '#5a4520', 750);
        x += mw + 0.1;
      });
    }, { slab: '#fff1e6' });
  }

  /** Frees what a walk built. */
  private clear(all: Group) {
    this.cast?.lines.dispose();
    this.cast?.lines.removeFromParent();
    all.traverse((part) => {
      const mesh = part as Mesh;
      mesh.geometry?.dispose();
      for (const m of [mesh.material ?? []].flat() as Material[]) {
        (m as MeshStandardMaterial & { map?: { dispose(): void } }).map?.dispose();
        m.dispose();
      }
    });
    all.removeFromParent();
  }

  /* ── the engine's side of the film ─────────────────────────────────────────────────────────── */

  setLabels(labels: DebugLabels) {
    if (labels.data !== this.cast?.walk) this.play(labels.data);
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
    const { o, W, H } = this.size;
    const look = lookAt(p, !!o.portrait || W / H < 1);
    const far = frame(this.camera, FOV, this.size, look, clock);
    this.land.draw(look.x, clock, 0, this.day);
    [this.fog.near, this.fog.far] = [far + 8, far + 90];
    this.fog.color.set(this.day ? DAY : SKY); // the far land fades into whichever sky the page wears
    this.sun.position.set(look.x - 7, 18, 15);
    this.sun.target.position.set(look.x, 1, look.z);
    for (const act of this.acts) act(p, clock);
    for (const act of this.cast?.acts ?? []) act(p, clock);
    this.read(p);
    this.people(p, clock);
    this.renderer.render(this.scene, this.camera);
  }

  /** The board: the tool's line lights once it is traced back, and the lens reads whichever line is being asked about. */
  private read(p: number) {
    const cast = this.cast;
    if (!cast) return;
    const glow = win(S.born + 0.22, S.born + 0.3, p);
    cast.lines.draw(p, { x: 0, y: 0, z: 0 }, (id) => (id === this.lit.tool ? glow : 0));
    const { x, y, much } = cast.lensAt(p);
    this.lensAt.visible = much > 0.01;
    this.lensAt.scale.setScalar(Math.max(0.001, much));
    this.lensAt.position.set(x, y, BOARD.z + 1.05);
  }

  private people(p: number, clock: number) {
    this.gait.tick(p, clock);
    const choose = (...all: (Reach | null)[]) => all.filter((r): r is Reach => !!r && r.much > 0.001).sort((a, b) => b.much - a.much)[0] ?? null;

    /* You walk back: you face where you go, and at rest you face what you are reading. */
    const you = this.gait.walk(youAt, youZ, p);
    const face = (x: number, z: number) => Math.atan2(x - you.x, z - you.z);
    const rest = you.x > X.model - 4 ? face(X.model, RING.z) : you.x > TOOL.x - 3 ? face(TOOL.x, TOOL.z) : you.x > X.record ? -0.6 : you.x < X.you - 0.5 ? -0.5 : 0.42;
    const holds = between(S.wrong + 0.44, S.who + 0.1, p, 0.03);
    const hand = { to: new Vector3(you.x + 0.25, 2.6, you.z + 0.55), much: holds };
    this.person.pose({
      at: new Vector3(you.x, 0.07, you.z), turn: turnTo(rest, you.heading, clamp(you.walks * 1.5)), step: you.step, stride: you.stride, air: 0, crouch: 0, sit: 0, lean: 0,
      tilt: Math.sin(clock * 1.7) * 0.02, look: [0.2, 0.12 + holds * 0.1], hands: [choose(hand), choose(hand)], clock, size: 1.2,
    });

    /* The agent: still for every read. A rerun sends it to the model again. */
    const agent = this.gait.walk(agentAt, agentZ, p);
    const atModel = agent.x > X.model - 4;
    const still = atModel ? Math.atan2(X.model - agent.x, RING.z - agent.z) : 0.5;
    this.agent.pose({
      at: new Vector3(agent.x, 0.07, agent.z), turn: turnTo(still, agent.heading, clamp(agent.walks * 1.5)), step: agent.step, stride: agent.stride, air: 0, crouch: 0, sit: 0, lean: 0,
      tilt: 0, look: [0.08, 0.08], hands: [null, null], clock: clock + 0.6, size: 1.2,
    });
  }
}
