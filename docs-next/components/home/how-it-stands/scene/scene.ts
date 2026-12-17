/**
 * The How it stands floor in 3D: the How it works floor (the clay pieces in components/home/clay/), with a gate in
 * front of the weather station. Each stop shows one real run (stands.json): the call the model asked for reaches the
 * gate, which refuses it, denies it or stops to ask You; a result comes back with what the tool did not check; the
 * answer meets your app's checks; and the standing lands on the record with its reasons. `draw` puts everything where
 * it is for a point of the story, so it can go backwards. Every word on a card comes from stands.json through copy.ts.
 */
import {
  AmbientLight,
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
  Vector3,
  WebGLRenderer,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from 'three';
import { frame } from '../../clay/camera';
import { card, modelBooth, ruler, spareStation, speech, weatherStation, wrap } from '../../clay/cast';
import { Figure, type Reach } from '../../clay/figure';
import { DAY, GOLD, RING, SKY, TOOL, VIOLET, X, isDay, lookOf, ringSpots } from '../../clay/floor';
import { Gait, turnTo } from '../../clay/gait';
import { INK, clamp, ease, lerp, paint, win } from '../../clay/kit';
import { world } from '../../clay/land';
import { between } from '../../clay/math';
import { ball, box, clay, put, solid, words } from '../../clay/models';
import { BOARD, EDGE, Lines, board, rowY } from '../../clay/record';
import { MONO, box as fill, dot, say, wide } from '../../clay/sheet';
import type { FilmEngine } from '../../stand/live';
import type { ResizeOpts } from '../../stand/stage';
import { STANDING_INK } from '../../how-it-works/scene/script';
import { ANSWER_CHECKS, LEDGER_PLAIN, LEDGER_RUN, RULE, RUN_LABEL, STANDING_WORDS, answerResult, issuesOf, ledgerCounts, list, times, plainAsk, plainLine, plainReason, plainStanding, rowsOf } from '../copy';
import type { StandData, StandRun, StandRunId } from '../types';
import { APP, GATE, LEDGER, MOUTH, S, agentAt, agentZ, lookAt, personAt, stopAt, type StandLabels } from './script';

const FOV = 26;
const RED = '#e5484d';
const GREEN = '#16a05a';
const AMBER = '#f59e0b';
const RIGHT = Math.PI / 2;
type Act = (p: number, clock: number) => void;
/** How wide a reason tag's words may run before they wrap. */
const TAG_MOST = 3.9;
/** Which run each stop puts on the record board, and for how long. The standing stop shows the rule instead. */
const SHOWN: readonly (readonly [StandRunId, number, number])[] = [
  ['shape', S.shape, S.rule],
  ['rule', S.rule, S.person],
  ['person', S.person, S.result],
  ['gap', S.result, S.answer],
  ['flag', S.answer, S.standing],
  [LEDGER_RUN, S.ledger, 1e9],
];

/** Shows a piece from `from` on, popping in; hides it again at `to` when given. */
function pop(one: Object3D, p: number, from: number, to = 1e9, took = 0.07) {
  const much = ease.back(win(from, from + took, p)) * (1 - win(to - 0.05, to, p));
  one.visible = much > 0.01;
  one.scale.setScalar(Math.max(0.001, much));
  return much;
}

export class StandFloor implements FilmEngine<StandLabels> {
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
  private readonly gait = new Gait();
  private readonly acts: Act[] = [];
  private cast: { all: Group; ladder: Group; boards: { lines: Lines; from: number; to: number }[]; acts: Act[]; data: StandData } | null = null;
  private day = true;
  private size = { W: 800, H: 500, o: {} as ResizeOpts };
  /** How much the weather station runs, and how much You hold the check-in card, for a point of the story. */
  private runs: (p: number) => number = () => 0;
  private holds: (p: number) => number = () => 0;

  constructor(canvas: HTMLCanvasElement, labels: StandLabels) {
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
    board(this.record, 'The record', [BOARD.w, BOARD.body], GOLD, INK, 'one saved run per stop');
    put(scene, this.app, [APP.x, 0, APP.z]);
    board(this.app, 'Your app’s answer checks', [APP.w, APP.h], VIOLET);
    put(scene, this.model, [X.model, 0, RING.z]);
    const booth = modelBooth(this.model);
    put(scene, this.tool, [TOOL.x, 0, TOOL.z]);
    this.tool.rotation.y = 0.25;
    const station = weatherStation(this.tool);
    this.acts.push((p, clock) => {
      /* The model speaks when it asks for a call, and when it answers. */
      const speaks = Math.max(...[S.shape, S.rule, S.person, S.result].map((s) => between(s + 0.04, s + 0.2, p)), between(S.shape + 0.5, S.shape + 0.6, p), between(S.answer + 0.04, S.answer + 0.3, p));
      booth.draw(clock, speaks);
      station.draw(clock, this.runs(p));
    });
    this.play(labels.data);
  }

  /* ── the gate ───────────────────────────────────────────────────────────────────────────────── */

  /**
   * The gate in front of the weather station: two posts, a beam with its name, a lamp, and an arm that drops across
   * the way when a call may not pass. `draw` takes how shut it is (0 open, 1 shut) and the lamp's colour.
   */
  private gate(to: Object3D) {
    const room = put(to, new Group(), [GATE.x, 0, GATE.z]);
    const post = clay('#c9c4d6');
    for (const x of [-GATE.half, GATE.half]) box(room, [0.32, GATE.high, 0.32], post, [x, GATE.high / 2, 0], 0.1);
    box(room, [GATE.half * 2 + 0.7, 0.62, 0.42], clay('#4f4a6b'), [0, GATE.high + 0.2, 0], 0.16);
    words(room, 'checked before the tool runs', 0.24, [0, GATE.high + 0.2, 0.23], '#ffffff');
    const lamp = paint('#d9d3ee', { emissive: '#000000', emissiveIntensity: 0.9 });
    ball(room, 0.24, lamp, [GATE.half + 0.05, GATE.high + 0.72, 0]);
    const arm = put(room, new Group(), [-GATE.half, 1.45, 0.3]);
    box(arm, [GATE.half * 2, 0.22, 0.18], clay('#ff5c80'), [GATE.half, 0, 0], 0.08);
    for (const x of [0.6, 1.6, 2.6]) box(arm, [0.36, 0.24, 0.2], clay('#ffffff'), [x, 0, 0.02], 0.05);
    return (shut: number, colour: string | null) => {
      arm.rotation.z = lerp(1.35, 0, ease.out(clamp(shut)));
      lamp.color.set(colour ?? '#d9d3ee');
      lamp.emissive.set(colour ?? '#000000');
    };
  }

  /** A card above the gate with its verdict: a heading in a colour, then the words, wrapped. */
  private verdict(to: Object3D, head: string, colour: string, text: string, code: string) {
    const said = wrap(text, 0.26, 700, 5.6);
    const w = Math.max(wide(ruler(), head, 0.24, 850), ...said.map((line) => wide(ruler(), line, 0.26, 700)), wide(ruler(), code, 0.16, 500, MONO)) + 0.8;
    const h = 0.62 + said.length * 0.36 + 0.36;
    return card(to, [w, h], (pen) => {
      fill(pen, 0.2, 0.17, wide(pen, head, 0.22, 850) + 0.4, 0.38, colour, 0.19);
      say(pen, head, 0.4, 0.37, 0.22, '#ffffff', 850);
      said.forEach((line, k) => say(pen, line, 0.4, 0.82 + k * 0.36, 0.26, INK, 700));
      say(pen, code, 0.4, h - 0.24, 0.16, '#6b6585', 500, undefined, { face: MONO });
    }, { slab: '#fffaf0' });
  }

  /* ── what changes with the data ─────────────────────────────────────────────────────────────── */

  /** Builds everything that depends on the runs. */
  private play(data: StandData) {
    if (this.cast) this.clear(this.cast.all);
    const all = put(this.scene, new Group(), [0, 0, 0]);
    /* The rule's rungs hang on the record board, so they live in its space. */
    const ladder = put(this.record, new Group(), [0, 0, 0]);
    const acts: Act[] = [];
    const { shape, rule, person, gap, flag } = data.runs;

    /* The weather station's name plate turns with it; every other tool the agents registered stands on the ring too. */
    const front = put(all, new Group(), [TOOL.x, 0, TOOL.z]);
    front.rotation.y = this.tool.rotation.y;
    words(front, 'weather', 0.36, [0, 1.42, 0.71], '#ffffff');
    const others = data.tools.filter((name) => name !== 'weather');
    const spots = ringSpots(others.length);
    others.forEach((name, i) => spareStation(all, spots[i]!, name, lookOf(name)));

    /* The record board shows one run per stop: its lines drop in, then the standing and its reasons land. */
    const boards = SHOWN.map(([id, from, to]) => {
      const run = data.runs[id];
      const rows = rowsOf(run).map((row, i) => ({ ...row, when: from + (id === LEDGER_RUN ? 0.06 : id === 'flag' ? 0.36 : 0.5) + i * 0.03 }));
      const lines = put(this.record, new Lines(rows), [0, 0, 0]);
      acts.push(...this.standing(all, run, lines, from + (id === LEDGER_RUN ? 0.3 : 0.72), Math.min(to, id === LEDGER_RUN ? 1e9 : to)));
      const name = card(all, [wide(ruler(), RUN_LABEL[id], 0.26, 800) + 0.7, 0.56], (pen) => say(pen, RUN_LABEL[id], 0.35, 0.29, 0.26, INK, 800), { slab: '#fff1b8' });
      name.position.set(X.record - BOARD.w / 2 + 0.3 + (wide(ruler(), RUN_LABEL[id], 0.26, 800) + 0.7) / 2, EDGE.top + 0.62, BOARD.z + 0.4);
      acts.push((p) => pop(name, p, from + 0.04, to));
      return { lines, from, to };
    });

    /* The gate, and each call the model asks for, flying from the model to the gate. */
    const shut = this.gate(all);
    const asks: [string, number, number][] = [
      [plainAsk(shape.gate?.asked ?? ''), S.shape + 0.06, S.shape + 0.42],
      [plainAsk(shape.calls[1] ?? ''), S.shape + 0.46, S.shape + 0.62],
      [plainAsk(rule.gate?.asked ?? ''), S.rule + 0.06, S.rule + 0.56],
      [plainAsk(person.gate?.asked ?? ''), S.person + 0.06, S.person + 0.4],
      [plainAsk(gap.calls[0] ?? ''), S.result + 0.06, S.result + 0.3],
    ];
    for (const [text, from, to] of asks) {
      const one = speech(all, `asks for ${text}`, false);
      acts.push((p, clock) => {
        const much = pop(one, p, from, to);
        if (!one.visible) return;
        const go = ease.inOut(win(from + 0.06, from + 0.16, p));
        one.position.set(lerp(MOUTH.x, GATE.x - 1.6, go), lerp(MOUTH.y, GATE.high + 1.55, go) + Math.sin(Math.PI * go) * 1.2 + Math.sin(clock * 2) * 0.04, lerp(MOUTH.z, GATE.z + 0.5, go));
        one.scale.setScalar(Math.max(0.001, much * 0.82));
      });
    }

    /* 1. The argument check: refused, sent back; the next call passes and the tool runs. */
    const refused = this.verdict(all, 'refused · the tool did not run', RED, list(issuesOf(shape)), "toolArgValidation: 'enforce' (default)");
    const ranOnce = this.verdict(all, 'passed · the tool ran', GREEN, `the tool ran ${times(shape.toolRan)}`, 'inputSchema matched');
    /* 2. The permission rule: denied. */
    const denied = this.verdict(all, `${valueOf(rule, 'result')} · the tool did not run`, RED, valueOf(rule, 'rationale'), `permissionChecker · ${valueOf(rule, 'policyRuleId')}`);
    /* 3. The check-in: the gate stops and asks You. */
    const waits = this.verdict(all, 'paused · waiting on you', AMBER, `the tool ran ${times(person.toolRan)}`, 'checkIn · the run is paused');
    const consent = this.consent(all, valueOf(person, 'willDo'));
    shadowless(consent);
    /* 4. The result: the gate lets it through; the tool says what it did not check. */
    const passes = this.verdict(all, 'passed · the tool ran', GREEN, 'the call was well formed and allowed', 'no rule, no check-in');
    const said = this.verdict(all, 'the tool’s own words', '#ff7a45', plainLine(gap.board.find((l) => l.key === 'coverageDeclared')!, gap).replace(/^Tool said: /, ''), 'absent({ checked, notChecked })');
    const atGate = (one: Object3D, w = 0) => one.position.set(GATE.x - 0.4 - w, GATE.high + 1.7, GATE.z + 0.6);
    const shown: [Object3D, number, number][] = [
      [refused, S.shape + 0.22, S.shape + 0.46], [ranOnce, S.shape + 0.6, S.rule],
      [denied, S.rule + 0.24, S.rule + 1], [waits, S.person + 0.24, S.result],
      [passes, S.result + 0.18, S.result + 0.36], [said, S.result + 0.4, S.result + 1],
    ];
    for (const [one, from, to] of shown) {
      acts.push((p) => {
        pop(one, p, from, to);
        atGate(one);
      });
    }
    /* The gate shuts for a refusal, a denial and a check-in, and opens for a call that passes. */
    const SHUT: readonly (readonly [number, number, string])[] = [
      [S.shape + 0.2, S.shape + 0.5, RED], [S.rule + 0.2, S.rule + 1, RED], [S.person + 0.2, S.result + 0.02, AMBER],
    ];
    const OPEN: readonly (readonly [number, number])[] = [[S.shape + 0.56, S.shape + 0.9], [S.result + 0.16, S.result + 0.5]];
    acts.push((p) => {
      const closed = Math.max(0, ...SHUT.map(([a, b]) => between(a, b, p, 0.04)));
      const red = SHUT.find(([a, b]) => p >= a && p < b)?.[2];
      const green = OPEN.some(([a, b]) => p >= a && p < b);
      shut(closed, red ?? (green ? GREEN : null));
    });
    this.runs = (p) => Math.max(between(S.shape + 0.58, S.shape + 0.72, p), between(S.result + 0.2, S.result + 0.36, p));

    /* The check-in card goes to You, and You hold it while the run waits. */
    acts.push((p, clock) => {
      const much = pop(consent, p, S.person + 0.3, S.result + 0.02);
      if (!consent.visible) return;
      const go = ease.inOut(win(S.person + 0.34, S.person + 0.5, p));
      consent.position.set(lerp(GATE.x - 1.2, personAt() + 1.5, go), lerp(GATE.high + 3.4, 4.4, go) + Math.sin(Math.PI * go) * 3 + Math.sin(clock * 2) * 0.04, lerp(GATE.z + 0.5, 1.0, go));
      consent.scale.setScalar(Math.max(0.001, much * lerp(0.9, 0.8, go)));
    });
    this.holds = (p) => between(S.person + 0.48, S.result, p, 0.03);

    /* 5. The answer goes out (the names-and-numbers check only flags here), and your app's checks report. */
    const answer = speech(all, flag.answer ?? '', false);
    shadowless(answer);
    acts.push((p, clock) => {
      const much = pop(answer, p, S.answer + 0.06, S.standing);
      if (!answer.visible) return;
      const go = ease.inOut(win(S.answer + 0.24, S.answer + 0.42, p));
      const at = new Vector3(MOUTH.x, MOUTH.y + Math.sin(clock * 2) * 0.05, MOUTH.z).lerp(new Vector3(personAt() + 1.3, 4.0, 0.9), go);
      at.y += Math.sin(Math.PI * go) * 5.2;
      answer.position.copy(at);
      answer.scale.setScalar(Math.max(0.001, much * lerp(1, 0.8, go)));
    });
    ANSWER_CHECKS.forEach((check, i) => {
      const one = this.checkCard(all, check.name, check.api, check.mode, answerResult(check, data), data.runs[check.run], i);
      acts.push((p) => {
        pop(one, p, S.answer + 0.3 + i * 0.06);
      });
    });

    /* 6. The standing: the rule, rung by rung, on the record board, each with the run that landed on it. */
    RULE.forEach((rung, i) => {
      const one = this.rung(rung.standing, rung.when, `${RUN_LABEL[rung.run]} · ${plainStanding(data.runs[rung.run])}`, data.runs[rung.run].standing === rung.standing);
      ladder.add(one);
      one.position.set(0, rowY(0) - 0.3 - i * 1.38, 0.45);
      acts.push((p) => pop(one, p, S.standing + 0.12 + i * 0.1, S.ledger));
    });

    /* 7. The ledger of the library's own checks, beside the record of the run that filed it. */
    const ledger = this.ledger(all, data.runs[LEDGER_RUN]);
    acts.push((p) => pop(ledger, p, S.ledger + 0.36, S.limits + 0.02, 0.1));

    this.cast = { all, ladder, boards, acts, data };
  }

  /** The standing stamp above the board and a gold tag beside each line a reason points at, for one run. */
  private standing(all: Group, run: StandRun, lines: Lines, at: number, until: number): Act[] {
    const word = (STANDING_WORDS[run.standing] ?? run.standing).toUpperCase();
    const ink = STANDING_INK[run.standing] ?? '#55556a';
    const plain = plainStanding(run);
    const code = `standing: ${run.standing}`;
    const stampW = Math.max(wide(ruler(), word, 0.6, 900), wide(ruler(), plain, 0.24, 700), wide(ruler(), code, 0.15, 500, MONO)) + 0.9;
    const stamp = card(all, [stampW, 1.76], (pen) => {
      pen.beginPath();
      pen.roundRect(0.08, 0.08, stampW - 0.16, 1.6, 0.22);
      pen.strokeStyle = ink;
      pen.lineWidth = 0.07;
      pen.stroke();
      say(pen, word, stampW / 2, 0.56, 0.6, ink, 900, undefined, { align: 'center' });
      say(pen, plain, stampW / 2, 1.06, 0.24, '#3b3752', 700, undefined, { align: 'center' });
      say(pen, code, stampW / 2, 1.42, 0.15, '#8a8799', 500, undefined, { align: 'center', face: MONO });
    }, { slab: '#fffaf0' });
    const below = new Map<string, number>();
    const tags = run.reasons.map((reason, i) => {
      const said = wrap(plainReason(reason.reason, run), 0.24, 800, TAG_MOST);
      const w = Math.max(...said.map((line) => wide(ruler(), line, 0.24, 800)), wide(ruler(), reason.reason, 0.14, 500, MONO)) + 0.78;
      const h = 0.2 + said.length * 0.32 + 0.24;
      const one = card(all, [w, h], (pen) => {
        dot(pen, 0.27, 0.27, 0.09, INK);
        said.forEach((line, k) => say(pen, line, 0.48, 0.27 + k * 0.32, 0.24, INK, 800));
        say(pen, reason.reason, 0.48, h - 0.2, 0.14, '#6b5a12', 500, undefined, { face: MONO });
      }, { slab: GOLD });
      const arrow = solid(all, new CylinderGeometry(0.0, 0.12, 0.34, 12), clay(GOLD), [0, 0, 0]);
      arrow.rotation.z = RIGHT;
      const line = lines.heightOf(reason.entry) ?? 4;
      const drop = below.get(reason.entry) ?? 0;
      below.set(reason.entry, drop + h + 0.08);
      return { one, arrow, y: line - drop - (h / 2 - 0.27), at: line - drop, w, i };
    });
    return [
      (p) => {
        const landed = ease.bounce(win(at, at + 0.09, p)) * (1 - win(until - 0.05, until, p));
        stamp.visible = landed > 0.01;
        stamp.position.set(X.record + BOARD.w / 2 - stampW / 2 - 0.2, lerp(EDGE.top + 5, EDGE.top + 0.95, landed), BOARD.z + 0.5);
        stamp.rotation.z = -0.05 * landed;
        for (const { one, arrow, y, at: lineY, w, i } of tags) {
          const out = ease.back(win(at - 0.02 + i * 0.02, at + 0.03 + i * 0.02, p)) * (1 - win(until - 0.05, until, p));
          one.visible = arrow.visible = out > 0.01;
          one.scale.setScalar(Math.max(0.001, out));
          one.position.set(EDGE.right + 0.55 + w / 2, y, BOARD.z + 0.55);
          arrow.position.set(EDGE.right + 0.32, lineY, BOARD.z + 0.55);
          arrow.scale.setScalar(Math.max(0.001, out));
        }
      },
    ];
  }

  /** The check-in the gate hands You: what the tool will do, and the two answers You can give. */
  private consent(to: Object3D, willDo: string) {
    const said = wrap(willDo, 0.26, 700, 4.8);
    const w = Math.max(...said.map((line) => wide(ruler(), line, 0.26, 700)), 3.6) + 0.8;
    const h = 0.7 + said.length * 0.36 + 0.75;
    return card(to, [w, h], (pen) => {
      say(pen, 'Approve this call?', 0.4, 0.38, 0.28, '#7a4a00', 850);
      said.forEach((line, k) => say(pen, line, 0.4, 0.84 + k * 0.36, 0.26, INK, 700));
      const y = h - 0.55;
      fill(pen, 0.4, y, 1.5, 0.4, GREEN, 0.2);
      say(pen, 'approve', 1.15, y + 0.21, 0.2, '#ffffff', 800, undefined, { align: 'center' });
      fill(pen, 2.05, y, 1.5, 0.4, '#8a8799', 0.2);
      say(pen, 'decline', 2.8, y + 0.21, 0.2, '#ffffff', 800, undefined, { align: 'center' });
    }, { slab: '#ffe9c2' });
  }

  /** One of your app's answer checks on its board: its name, its API, how it is on, and what it said in its run. */
  private checkCard(to: Object3D, name: string, api: string, mode: string, result: string, run: StandRun, i: number) {
    const w = APP.w - 0.6;
    const h = 1.62;
    const good = run.validation?.status === 'passed';
    const one = card(to, [w, h], (pen) => {
      fill(pen, 0.14, 0.16, 0.1, h - 0.32, good ? GREEN : AMBER, 0.05);
      say(pen, name, 0.4, 0.36, 0.3, INK, 850, w - 0.6);
      say(pen, api, 0.4, 0.68, 0.16, '#6b6585', 500, w - 0.6, { face: MONO });
      say(pen, mode, 0.4, 0.96, 0.19, '#5a5378', 650, w - 0.6);
      const rw = wide(pen, result, 0.2, 800) + 0.4;
      fill(pen, 0.38, 1.13, rw, 0.36, good ? GREEN : RED, 0.18);
      say(pen, result, 0.58, 1.32, 0.2, '#ffffff', 800);
    }, { slab: '#efeaff' });
    one.position.set(APP.x, 0.75 + APP.h - 0.85 - 0.3 - h / 2 - i * (h + 0.16), APP.z + 0.4);
    return one;
  }

  /** One rung of the standing's rule: the word, when it is given, and the run here that landed on it. */
  private rung(standing: string, when: string, example: string, landed: boolean) {
    const w = BOARD.w - 0.6;
    const h = 1.22;
    const ink = STANDING_INK[standing] ?? '#55556a';
    const word = (STANDING_WORDS[standing] ?? standing).toUpperCase();
    return card(new Group(), [w, h], (pen) => {
      pen.beginPath();
      pen.roundRect(0.18, 0.18, 3.1, h - 0.36, 0.18);
      pen.strokeStyle = ink;
      pen.lineWidth = 0.06;
      pen.stroke();
      say(pen, word, 1.73, h / 2, 0.36, ink, 900, 2.9, { align: 'center' });
      say(pen, when, 3.6, 0.44, 0.27, INK, 800, w - 3.8);
      say(pen, `${landed ? 'here: ' : ''}${example}`, 3.6, 0.85, 0.2, '#5a5378', 650, w - 3.8);
    }, { slab: '#fffdf8' });
  }

  /** The disposition ledger: each of the library's integrity checks, and what it filed in this run. */
  private ledger(to: Object3D, run: StandRun) {
    const w = 7.2;
    const rows = run.ledger;
    const h = 1.15 + rows.length * 0.5 + 0.25;
    const one = card(to, [w, h], (pen) => {
      say(pen, 'The integrity ledger', 0.3, 0.36, 0.3, INK, 850);
      say(pen, 'its own record · the standing does not read it', 0.3, 0.72, 0.18, '#6b6585', 650, w - 0.6, { italic: true });
      rows.forEach((row, i) => {
        const y = 1.15 + i * 0.5;
        const counts = ledgerCounts(row);
        const met = row.checked > 0;
        fill(pen, 0.2, y - 0.02, w - 0.4, 0.44, met ? '#e3f6ea' : '#f1eef8', 0.12);
        say(pen, LEDGER_PLAIN[row.check] ?? row.check, 0.36, y + 0.2, 0.18, INK, 700, w - 2.9);
        let x = w - 0.32;
        for (const [label, n] of [...counts].reverse()) {
          const text = `${label} ${n}`;
          const cw = wide(pen, text, 0.16, 800) + 0.28;
          x -= cw;
          fill(pen, x, y + 0.04, cw, 0.32, label === 'passed' ? GREEN : label === 'failed' ? RED : '#8a8799', 0.16);
          say(pen, text, x + 0.14, y + 0.21, 0.16, '#ffffff', 800);
          x -= 0.08;
        }
      });
    }, { slab: '#fffaf0' });
    one.position.set(LEDGER.x, 0.4 + h / 2 + 0.4, LEDGER.z + 0.6);
    return one;
  }

  /** Frees what a play built. */
  private clear(all: Group) {
    for (const { lines } of this.cast?.boards ?? []) {
      lines.dispose();
      lines.removeFromParent();
    }
    const free = (part: Object3D) => {
      const mesh = part as Mesh;
      mesh.geometry?.dispose();
      for (const m of [mesh.material ?? []].flat() as Material[]) {
        (m as MeshStandardMaterial & { map?: { dispose(): void } }).map?.dispose();
        m.dispose();
      }
    };
    all.traverse(free);
    all.removeFromParent();
    this.cast?.ladder.traverse(free);
    this.cast?.ladder.removeFromParent();
  }

  /* ── the engine's side of the film ─────────────────────────────────────────────────────────── */

  setLabels(labels: StandLabels) {
    if (labels.data !== this.cast?.data) this.play(labels.data);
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
    this.write(p);
    this.people(p, clock);
    this.renderer.render(this.scene, this.camera);
  }

  /** Each run's lines drop onto the board at its stop, and leave with it. */
  private write(p: number) {
    for (const { lines, from, to } of this.cast?.boards ?? []) {
      lines.visible = p >= from && p < to;
      if (lines.visible) lines.draw(p, { x: 0, y: EDGE.top + 1.2, z: 0.8 }, () => 0);
    }
  }

  private people(p: number, clock: number) {
    this.gait.tick(p, clock);
    const choose = (...all: (Reach | null)[]) => all.filter((r): r is Reach => !!r && r.much > 0.001).sort((a, b) => b.much - a.much)[0] ?? null;

    /* The agent carries each call to the gate, then stands by the record. */
    const agent = this.gait.walk(agentAt, agentZ, p);
    const atGate = agent.x > X.record + BOARD.w / 2 + 3;
    const still = atGate ? Math.atan2(GATE.x - agent.x, GATE.z - 0.4 - agent.z) : -0.5;
    this.agent.pose({
      at: new Vector3(agent.x, 0.07, agent.z), turn: turnTo(still, agent.heading, clamp(agent.walks * 1.5)), step: agent.step, stride: agent.stride, air: 0, crouch: 0, sit: 0, lean: 0,
      tilt: 0, look: [0.08, 0.08], hands: [null, null], clock: clock + 0.6, size: 1.2,
    });

    /* You: You hold the check-in card while the run waits, and take the answer when it comes. */
    const px = personAt();
    const card = this.holds(p);
    const gets = between(S.answer + 0.4, S.standing, p, 0.03);
    const hand = { to: new Vector3(px + 0.3, 2.6, 1.3), much: Math.max(card, gets) };
    this.person.pose({
      at: new Vector3(px, 0.07, 0.75), turn: 0.42, step: 0, stride: 0, air: 0, crouch: 0, sit: 0, lean: 0, tilt: Math.sin(clock * 1.7) * 0.02,
      look: [0.2, 0.12 + Math.max(card, gets) * 0.1], hands: [choose(hand), choose(hand)], clock, size: 1.2,
    });
  }
}

/** A card that flies past the boards casts no shadow on them: a grey square on the record reads as a stray piece. */
const shadowless = (one: Object3D) => one.traverse((part) => {
  part.castShadow = false;
});
const valueOf = (run: StandRun, key: string) => run.gate?.fields.find(([k]) => k === key)?.[1] ?? '';
