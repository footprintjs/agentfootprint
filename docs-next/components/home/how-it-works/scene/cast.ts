/**
 * One run on the set: what the run's data puts there (its tools, its record's lines, its messages, its standing) and
 * where each of them is at every moment. Built again when another run is picked; freed with `dispose`.
 *
 * The roles hold in every frame. The postman (the framework) carries every message and is the only one who writes the
 * record: a step's lines rise over him as the step writes them and fly to the glass when it commits. The brain only
 * reads and answers, and its words stay violet and dashed. A tool moves only when its turn comes. The fairy (the check)
 * comes only when the app turned checking on, and only reads the glass.
 */
import { Group, Quaternion, Vector3 } from 'three';
import { BADGE, STANDING_WORDS, plainCall, plainLine, plainStanding, plainValues, toolNameOf } from '../copy';
import type { HowRun } from '../types';
import { standingCard, tag } from './boards';
import type { Brain } from './brain';
import { namePlate, speech, thought } from './bubbles';
import type { Card } from './card';
import type { Chat } from './chat';
import { Fairy } from './fairy';
import { Kit } from './kit';
import { FILM_WORDS, packetRows } from './labels';
import { markOf } from './marks';
import { clamp, ease, lerp, span, win } from './math';
import { GOLD, MODEL, STANDING_TINT } from './palette';
import { Parcel, ParcelParts } from './parcel';
import type { Postman } from './postman';
import { GLASS, type Glass } from './record';
import { B, checking, commitsOf, deliveredAt, fateOf, routeOf, schedule, ticksOf, type Fate, type Moment } from './script';
import { BRAIN, HOME, LAPTOP, POOL } from './set';
import { Staged } from './staged';
import { ToolRack } from './tools';
import { Walk } from './walk';

/** What a frame knows besides the run: the cursor, the clock, the screen's shape and the camera. */
export interface Moment3 {
  readonly p: number;
  readonly clock: number;
  readonly tall: boolean;
  readonly right: Vector3;
  readonly up: Vector3;
  readonly view: Quaternion;
}

const field = (run: HowRun, id: string, key: string) => run.entries.find((e) => e.id === id)?.fields.find(([k]) => k === key)?.[1] ?? '';
const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** The brain's head, where what it is given goes in; where its words and its thinking show. */
const HEAD = v3(BRAIN.x, 0.48, BRAIN.z + 0.12);
const THOUGHT_AT = v3(BRAIN.x - 0.1, 1.12, BRAIN.z + 0.2);
const SAY_AT = v3(BRAIN.x + 0.35, 1.22, BRAIN.z + 0.45);
/** Where the laptop's screen takes what reaches you. */
const SCREEN_IN = v3(LAPTOP.x + 0.2, 0.6, LAPTOP.z - 0.2);

/** A jump onto the stage: out of the ring's middle, over in an arc, a bounce as it lands. `k` 0 to 1. */
function jump(k: number, x: number, z: number, high: number) {
  const fly = ease.out(Math.min(1, k / 0.8));
  const arc = Math.sin(Math.PI * Math.min(1, k / 0.8));
  return { x: lerp(POOL.x, x, fly), y: high * arc + 0.04 * Math.sin(Math.PI * Math.max(0, (k - 0.8) / 0.2)), z: lerp(POOL.z, z, fly), squash: 0.12 * Math.sin(Math.PI * Math.max(0, (k - 0.75) / 0.25)), arc };
}

export class Cast {
  readonly kit = new Kit();
  readonly set = new Group();
  readonly labels = new Group();
  /** Every card that turns to the camera. */
  readonly faces: Card[] = [];
  /** The cards the camera keeps on screen while they show. */
  readonly framed: Card[] = [];
  readonly fate: Fate;
  /** When each of the run's steps commits, on the cursor. */
  readonly commits: readonly number[];
  private readonly moments: readonly Moment[];
  private readonly staged: Staged;
  private readonly rack: ToolRack;
  private readonly walk: Walk;
  private readonly plates: { readonly card: Card; readonly at: () => Vector3 }[] = [];
  private readonly footPlate: Card;
  private readonly think: Card;
  private readonly request: Card;
  private readonly answer: Card;
  private readonly parcels: { readonly ask: Parcel; readonly call: Parcel; readonly result: Parcel; readonly answer: Parcel; readonly notice: Parcel | null };
  private readonly standing: Card;
  readonly fairy: Fairy | null;
  private readonly checkTag: Card | null;
  private readonly ticks: ReturnType<typeof ticksOf>;
  /** Where lines are being written or landing this frame, and the fairy's wand: for the sparks. */
  writing: Vector3[] = [];
  wand: Vector3 | null = null;

  constructor(
    readonly run: HowRun,
    private readonly glass: Glass,
  ) {
    this.fate = fateOf(run);
    const card = <C extends Card>(c: C): C => {
      this.faces.push(c);
      this.framed.push(c);
      this.labels.add(c);
      return c;
    };

    /* the record's lines: staged over the postman as their step writes them, landing on the glass at its commit */
    this.moments = schedule(run.entries);
    this.commits = commitsOf(this.moments);
    this.ticks = ticksOf(run);
    const rows = run.entries.map((entry) => ({ id: entry.id, from: entry.from, text: plainLine(entry, run), badge: BADGE[entry.from], mark: markOf(entry, run) }));
    glass.write(rows.map((row, i) => ({ ...row, when: this.moments[i]!.land, ...(this.ticks[i] ? { tick: this.ticks[i] } : {}) })));
    this.staged = new Staged(rows, this.moments);
    for (const c of this.staged.cards) {
      this.framed.push(c);
      this.labels.add(c);
    }
    this.walk = new Walk(routeOf(this.fate), 10);

    /* the tools: every registered one the film has an object for */
    const called = toolNameOf(run);
    this.rack = new ToolRack(this.kit, run.calls[0]?.tools ?? [], called);
    this.set.add(this.rack);
    for (const plate of this.rack.plates) this.plates.push({ card: card(plate.card), at: plate.at });
    this.plates.push({ card: card(namePlate(FILM_WORDS.model, MODEL)), at: () => v3(BRAIN.x + 0.1, 0.03, BRAIN.z + 0.5) });
    this.footPlate = card(namePlate(FILM_WORDS.framework, GOLD, FILM_WORDS.frameworkJob));

    /* what the brain says, and what it thinks */
    this.think = card(thought(FILM_WORDS.thinking));
    const asked = run.entries.find((e) => e.from === 'model')?.fields.find(([k]) => k === 'toolCalls')?.[1] ?? '';
    this.request = card(speech(plainCall(asked), FILM_WORDS.modelWords));
    this.answer = card(speech(plainValues(run.answer.text), FILM_WORDS.modelWords));

    /* what the postman carries, each with its real message on its tag; a parcel for the model says what it sees */
    const parts = new ParcelParts(this.kit);
    const parcel = (label: ConstructorParameters<typeof Parcel>[1]) => {
      const one = new Parcel(parts, label);
      this.set.add(one);
      if (one.tag) {
        this.faces.push(one.tag);
        this.framed.push(one.tag);
        this.labels.add(one.tag);
      }
      return one;
    };
    const sees = (i: number) => {
      const call = run.calls[i];
      return call ? { title: FILM_WORDS.sees(call.iteration), rows: packetRows(call), foot: FILM_WORDS.notEvidence } : undefined;
    };
    const kind = run.tool.kind === 'threw' ? FILM_WORDS.failed : run.tool.kind === 'absent' ? FILM_WORDS.absent : FILM_WORDS.result;
    this.parcels = {
      ask: parcel({ kind: FILM_WORDS.yourQuestion, message: field(run, 'history[0]', 'content'), ink: '#9d3a52', sees: sees(0) }),
      call: parcel({ kind: FILM_WORDS.call, message: asked, ink: '#5b3fb0' }),
      result: parcel({ kind, message: field(run, 'history[2]', 'content') || run.tool.text, ink: run.tool.kind === 'threw' ? '#b3261e' : run.tool.kind === 'absent' ? '#8a5a00' : '#0f6e66', sees: sees(1) }),
      answer: parcel({ kind: run.answer.heldBack ? FILM_WORDS.held : FILM_WORDS.answer, message: run.answer.text, ink: '#5b3fb0' }),
      notice: run.withheld ? parcel({ kind: FILM_WORDS.withheld, message: run.delivered, ink: '#b3261e' }) : null,
    };

    /* the standing beside the record; the fairy only when the app turned checking on */
    this.standing = card(standingCard(run));
    this.fairy = checking(run) ? new Fairy(this.kit) : null;
    if (this.fairy) this.set.add(this.fairy);
    this.checkTag = this.fairy ? card(tag(FILM_WORDS.checkReads, GOLD)) : null;
  }

  /** Right of the glass on a wide screen (the caption has the left), above it on a tall one. */
  private boardAt(w: number, h: number, tall: boolean): Vector3 {
    const top = this.glass.top;
    return tall ? this.glass.localToWorld(v3(0, top + 0.14 + h / 2, 0.2)) : this.glass.localToWorld(v3(1.3 + 0.24 + w / 2, top - h / 2, 0.3));
  }

  /** How much the postman is walking under the following light: from his landing until the film goes back to the laptop. */
  follow(p: number): number {
    return span(B.jumpPostman[1] - 0.05, B.jumpPostman[1] + 0.05, deliveredAt(this.fate) + 0.3, deliveredAt(this.fate) + 0.5, p);
  }

  draw(m: Moment3, postman: Postman, brain: Brain) {
    const { p, clock } = m;
    const zoom = m.tall ? 1.22 : 1;
    const show = (c: Card, much: number, at: Vector3, pop = true) => {
      c.position.copy(at);
      c.show(much, pop);
      if (c.visible) c.scale.multiplyScalar(zoom);
    };
    const parcels = this.parcels;
    const delivered = deliveredAt(this.fate);

    /* the brain: drops onto its plinth's place; it lights from inside only while it works */
    const jb = jump(win(...B.jumpBrain, p), BRAIN.x, BRAIN.z, 0.7);
    brain.visible = p > B.jumpBrain[0];
    brain.position.set(jb.x, jb.y, jb.z);
    brain.scale.set(BRAIN.size * (1 + jb.squash * 0.5), BRAIN.size * (1 - jb.squash), BRAIN.size * (1 + jb.squash * 0.5));
    const working = Math.max(span(...B.work1, p), span(...B.work2, p));
    brain.draw(working, 0.18 * span(B.fairy[0], B.fairy[1], B.fairy[2], B.fairy[3], p));

    /* the tools jump in one after another and settle; the called one works when it has the call */
    const n = Math.max(1, this.rack.count);
    const offered = Math.max(span(B.handAsk[0] - 0.02, B.handAsk[0], B.handAsk[1], B.handAsk[1] + 0.06, p), span(B.handResult[0] - 0.02, B.handResult[0], B.handResult[1], B.handResult[1] + 0.06, p));
    this.rack.draw({ clock, jump: (i) => win(lerp(B.jumpTools[0], B.jumpTools[1] - 0.12, i / n), lerp(B.jumpTools[0] + 0.12, B.jumpTools[1], i / n), p), offered, work: span(...B.toolWork, p), failed: this.run.tool.kind === 'threw' });

    /* the postman: jumps in last, salutes, then walks his round; he holds a parcel whenever he has one */
    const gait = this.walk.at(p);
    const jp = jump(win(...B.jumpPostman, p), HOME[0], HOME[1], 0.9);
    const landed = p >= B.jumpPostman[1];
    const reach = Math.max(
      span(B.handAsk[0] - 0.04, B.handAsk[0], B.handAsk[1], B.handAsk[1] + 0.03, p),
      span(B.handTool[0] - 0.04, B.handTool[0], B.handTool[1], B.handTool[1] + 0.03, p),
      span(B.handResult[0] - 0.04, B.handResult[0], B.handResult[1], B.handResult[1] + 0.03, p),
      span(delivered - 0.06, delivered - 0.02, delivered, delivered + 0.04, p),
    );
    const holds = [
      win(...B.pickAsk, p) * (1 - win(B.handAsk[1] - 0.02, B.handAsk[1], p)),
      win(...B.pickRequest, p) * (1 - win(B.handTool[1] - 0.02, B.handTool[1], p)),
      win(...B.takeResult, p) * (1 - win(B.handResult[1] - 0.02, B.handResult[1], p)),
      win(...B.pickAnswer, p) * (1 - win(delivered - 0.01, delivered, p)),
    ];
    const note = Math.max(0, ...this.moments.map((mo) => span(mo.up - 0.03, mo.up - 0.01, mo.up + 0.02, mo.up + 0.05, p)));
    postman.visible = p > B.jumpPostman[0];
    postman.pose({
      x: landed ? gait.x : jp.x,
      z: landed ? gait.z : jp.z,
      turn: landed ? gait.turn : HOME[2] + (1 - win(...B.jumpPostman, p)) * 3,
      lift: landed ? 0 : jp.y,
      phase: gait.phase,
      moving: landed ? gait.moving : 0,
      carry: clamp(Math.max(...holds) * 1.5),
      reach,
      salute: span(...B.salute, p),
      tuck: landed ? 0 : jp.arc,
      note,
    });
    const carry = postman.carry();

    /* the lines: staged over his cap as they are written, then flown to the glass at the commit */
    const crown = postman.crown();
    this.writing = this.staged.draw({ p, right: m.right, up: m.up, view: m.view, zoom }, crown, (i) => this.glass.slot(i));

    /* name plates while the cast is introduced; his says what he does */
    const plated = span(...B.plates, p);
    for (const plate of this.plates) show(plate.card, plated, plate.at(), false);
    show(this.footPlate, plated, v3(postman.position.x, 0.02, postman.position.z + 0.32), false);

    /* the parcels: each with its real message, carried in his hand from where it starts to where it goes */
    /* on a phone the check's shot is the glass alone: the answer he holds keeps its tag folded while the check reads */
    const folded = m.tall ? 1 - span(B.answer[3], B.answer[3] + 0.06, B.standing[1], B.standing[1] + 0.06, p) : 1;
    const place = (one: Parcel, at: Vector3, much: number, side: 1 | -1 = 1, label = much) => one.place(at, much, m.right, m.up, zoom, m.tall ? 0 : side, label);
    const into = (from: Vector3, to: Vector3, beat: readonly number[]) => from.clone().lerp(to, ease.inOut(win(beat[0]!, beat[1]!, p)));
    /* your question leaves the screen as light and lands in his hand */
    place(parcels.ask, into(carry, HEAD, B.handAsk), holds[0]!);
    place(parcels.call, into(carry, this.rack.over(), B.handTool), holds[1]!);
    const result = win(...B.result, p) * (1 - win(B.handResult[1] - 0.02, B.handResult[1], p));
    place(parcels.result, into(this.rack.over(), carry, B.takeResult).lerp(HEAD, ease.inOut(win(B.handResult[0], B.handResult[1], p))), result, -1);
    const swap = this.fate === 'withheld' ? win(B.standing[0], B.standing[1], p) : 0;
    const out = into(carry, SCREEN_IN, [delivered - 0.03, delivered]);
    place(parcels.answer, out, holds[3]! * (1 - swap), this.fate === 'out' ? 1 : -1, holds[3]! * (1 - swap) * folded);
    if (parcels.notice) place(parcels.notice, out, holds[3]! * swap, -1, holds[3]! * swap * folded);

    /* the brain's thinking and its words: violet and dashed, never on the record as they are said */
    show(this.think, working, THOUGHT_AT.clone().setY(THOUGHT_AT.y + Math.sin(clock * 1.6) * 0.02));
    show(this.request, span(...B.request, p), SAY_AT);
    show(this.answer, span(...B.answer, p), SAY_AT);

    /* the check: with checking on, the fairy reads the glass and ticks each line the run checked */
    const standingFrom = this.fairy ? B.standing : B.standingOut;
    this.wand = null;
    if (this.fairy && this.checkTag) {
      const much = span(...B.fairy, p);
      this.fairy.draw(clock, much, m.tall ? 0.6 : 1);
      this.fairy.position.copy(this.fairyAt(p, clock, m.tall ? 0.6 : 1));
      this.fairy.rotation.set(0, this.glass.rotation.y - 0.25, 0.3);
      /* mirrored: she reads from the glass's right, her wand reaching back to the ticks */
      this.fairy.scale.x *= -1;
      this.fairy.updateMatrixWorld(true);
      if (much > 0.05) this.wand = this.fairy.tip();
      show(this.checkTag, much, this.glass.localToWorld(v3(-0.4, this.glass.top + 0.16, 0.1)));
    }
    const shown = win(standingFrom[0], standingFrom[1], p);
    show(this.standing, shown, this.boardAt(this.standing.w * zoom, this.standing.h * zoom, m.tall));
  }

  /** Where the fairy hovers: over the glass's top right, then just right of each line she ticks, its tick under her wand. */
  private fairyAt(p: number, clock: number, size: number): Vector3 {
    const glass = this.glass;
    const across = new Vector3(1, 0, 0).transformDirection(glass.matrixWorld);
    const beside = (at: Vector3) => at.clone().addScaledVector(across, 0.62 * size).addScaledVector(glass.out(), 0.12).add(new Vector3(0, -0.2, 0));
    const stops = [glass.localToWorld(v3(GLASS.w / 2 + 0.55 * size, glass.top + 0.25, 0.4))];
    const times: number[] = [B.fairy[1]];
    this.ticks.forEach((tick, i) => {
      if (!tick) return;
      stops.push(beside(glass.tickAt(i)));
      times.push(tick.at);
    });
    stops.push(stops[0]!.clone().add(v3(0, -0.1, 0)));
    times.push(B.standing[0]);
    let k = times.findIndex((t) => t > p);
    if (k < 0) k = times.length;
    const at = k === 0 ? stops[0]! : k >= times.length ? stops.at(-1)! : stops[k - 1]!.clone().lerp(stops[k]!, ease.inOut(win(times[k - 1]! + 0.01, times[k]!, p)));
    return at.clone().add(v3(0, Math.sin(clock * 2.2) * 0.02, 0));
  }

  /** How much line `id` is lit by the standing's reasons. */
  litFor(id: string, p: number): number {
    const from = this.fairy ? B.standing : B.standingOut;
    return this.run.reasons.some((r) => r.entry === id) ? win(from[0], from[1] + 0.05, p) * (1 - win(7.0, 7.2, p)) : 0;
  }

  /** Where your question leaves the screen, and where it lands: his hand at home. */
  asked(): [Vector3, Vector3] {
    return [SCREEN_IN.clone().setY(0.9), v3(HOME[0], 0.55, HOME[1] + 0.1)];
  }

  /** The chat on the laptop at `p`. */
  chat(p: number, clock: number, still: boolean): Chat {
    const asked = field(this.run, 'history[0]', 'content');
    const sent = p >= B.enter[2];
    const typed = sent ? '' : asked.slice(0, Math.round(asked.length * win(B.type[0], B.type[1], p)));
    const delivered = p >= deliveredAt(this.fate);
    const answer = delivered ? { text: this.run.delivered.split('\n\n---\n\n')[0] ?? '', withheld: this.run.withheld } : null;
    const badge = delivered
      ? { word: STANDING_WORDS[this.run.standing] ?? this.run.standing, line: plainStanding(this.run), tint: STANDING_TINT[this.run.standing] ?? '#b4b4c0', note: this.run.liveStanding === null ? FILM_WORDS.savedRecording : '' }
      : null;
    return { typed, caret: !sent && (still || clock % 1 < 0.6), sent: sent ? asked : null, waiting: sent && !delivered, send: span(...B.enter, p) > 0.3, answer, badge };
  }

  dispose() {
    for (const c of this.faces) c.dispose();
    this.staged.dispose();
    this.kit.dispose();
    this.set.removeFromParent();
    this.labels.removeFromParent();
  }
}
