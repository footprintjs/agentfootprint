/**
 * One run on the set: what the run's data puts there (its tools, its record's lines, its messages, its standing) and
 * where each of them is at every moment. Built again when another run is picked; freed with `dispose`.
 *
 * The roles hold in every frame. The postman (the framework) carries every message and is the only one who writes the
 * record: a step's lines rise over him as the step writes them and fly to the glass when it commits. The model only
 * reads and answers, and its words stay violet and dashed. A tool moves only when its turn comes; a note its own code
 * (the agentfootprint helper) clips to its answer is on the parcel when it leaves the tool, never added by him. The
 * fairy (the check) comes only when the app turned checking on, and only reads the glass. A tag never covers the
 * model or a tool when it has a clear side.
 */
import { Group, Quaternion, Vector3 } from 'three';
import {
  FLIGHT,
  Fairy,
  GLASS,
  GOLD,
  Materials,
  Parcel,
  ParcelParts,
  Staged,
  ToolRack,
  Walk,
  clamp,
  ease,
  TIP,
  jump,
  lerp,
  namePlate,
  noteCard,
  noteLabel,
  pill,
  span,
  speech,
  thought,
  win,
  type Card,
  type Hang,
  type Hologram,
  type Chat,
  type Glass,
  type Label,
  type Moment,
  type Postman,
} from '../../cinematic';
import { BADGE, STANDING_WORDS, plainCall, plainLine, plainStanding, plainValues, toolNameOf } from '../copy';
import type { HowRun } from '../types';
import { standingCard } from './boards';
import { FILM_WORDS, packetRows } from './labels';
import { markOf } from './marks';
import { HOME, LAPTOP, MODEL_AT, POOL, TOOL_SEATS, TOOL_SIZE, TOOL_SIZES } from './places';
import { B, checking, commitsOf, deliveredAt, fateOf, flying, routeOf, schedule, ticksOf, type Fate } from './script';
import { STANDING_TINT, VOICE } from './tones';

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

/** The tool's own answer as the run holds it. */
const answerOf = (run: HowRun) => field(run, 'history[2]', 'content') || run.tool.text;
/** The note the agentfootprint absent() helper writes into a tool's answer: its marker opens the answer. */
const ABSENT = /^\s*\{\s*"af_absent"\s*:\s*true/;
/** The note's own words: the answer's first two members (its marker and its outcome), as the record holds them. */
const noteWords = (answer: string) => (answer.match(/[^,{]+/g) ?? []).slice(0, 2).map((part) => part.trim());
/** A found-nothing answer in plain words, from the tool's declaration on the record; none without one. */
function coverageOf(run: HowRun): string[] | undefined {
  const declared = run.entries.find((e) => e.key === 'coverageDeclared');
  const v = (key: string) => declared?.fields.find(([k]) => k === key)?.[1];
  const [looked, checked, not] = [v('lookedFor'), v('checked'), v('notChecked')];
  return run.tool.kind === 'absent' && looked && checked && not ? FILM_WORDS.coverage(looked, checked, not) : undefined;
}
/** Where the laptop's screen takes what reaches you. */
const SCREEN_IN = v3(LAPTOP.x + 0.2, 0.6, LAPTOP.z - 0.2);

/** Where the cast jumps in from: the ring's middle. */
const RING = [POOL.x, POOL.z] as const;

export class Cast {
  readonly kit = new Materials();
  readonly set = new Group();
  readonly labels = new Group();
  /** Every card that turns to the camera. */
  readonly faces: Card[] = [];
  /** The cards the camera keeps on screen while they show. */
  readonly framed: Card[] = [];
  readonly fate: Fate;
  /** When each of the run's steps commits, on the cursor. */
  readonly commits: readonly number[];
  /** When each of the record's lines rises and lands. */
  readonly moments: readonly Moment[];
  private readonly staged: Staged;
  private readonly rack: ToolRack;
  private readonly walk: Walk;
  private readonly plates: { readonly card: Card; readonly at: () => Vector3 }[] = [];
  private readonly footPlate: Card;
  private readonly think: Card;
  private readonly request: Card;
  private readonly answer: Card;
  private readonly parcels: { readonly ask: Parcel; readonly call: Parcel; readonly result: Parcel; readonly answer: Parcel; readonly notice: Parcel | null };
  /** Who wrote the note clipped to the tool's answer, when the tool's own code clipped one. */
  private readonly noteTag: Card | null;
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
    const rows = run.entries.map((entry) => ({ id: entry.id, tone: VOICE[entry.from], quoted: entry.from === 'model', text: plainLine(entry, run), badge: BADGE[entry.from], mark: markOf(entry, run) }));
    glass.write(rows.map((row, i) => ({ ...row, when: this.moments[i]!.land, ...(this.ticks[i] ? { tick: this.ticks[i] } : {}) })));
    this.staged = new Staged(rows, this.moments);
    for (const c of this.staged.cards) {
      this.framed.push(c);
      this.labels.add(c);
    }
    this.walk = new Walk(routeOf(this.fate), 10);

    /* the tools: every registered one the film has an object for */
    const called = toolNameOf(run);
    this.rack = new ToolRack(this.kit, run.calls[0]?.tools ?? [], called, { seats: TOOL_SEATS, size: TOOL_SIZE, sizes: TOOL_SIZES, from: RING, tone: VOICE.tool });
    this.set.add(this.rack);
    for (const plate of this.rack.plates) this.plates.push({ card: card(plate.card), at: plate.at });
    /* the model's name glows across it (the hologram's own): no plate */
    this.footPlate = card(namePlate(FILM_WORDS.framework, GOLD, FILM_WORDS.frameworkJob));

    /* what the model says, and what it thinks */
    this.think = card(thought(FILM_WORDS.thinking));
    const asked = run.entries.find((e) => e.from === 'model')?.fields.find(([k]) => k === 'toolCalls')?.[1] ?? '';
    this.request = card(speech(plainCall(asked), FILM_WORDS.modelWords));
    this.answer = card(speech(plainValues(run.answer.text), FILM_WORDS.modelWords));

    /* what the postman carries, each with its real message on its tag; a parcel for the model says what it sees */
    const parts = new ParcelParts(this.kit);
    const parcel = (label: Label) => {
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
      ask: parcel({ kind: FILM_WORDS.yourQuestion, message: field(run, 'history[0]', 'content'), ink: '#9d3a52', sees: sees(0), mark: FILM_WORDS.shortened }),
      call: parcel({ kind: FILM_WORDS.call, message: asked, ink: '#5b3fb0', mark: FILM_WORDS.shortened }),
      result: parcel({ kind, message: answerOf(run), ink: run.tool.kind === 'threw' ? '#b3261e' : run.tool.kind === 'absent' ? '#8a5a00' : '#0f6e66', sees: sees(1), mark: FILM_WORDS.shortened, plain: coverageOf(run) }),
      answer: parcel({ kind: run.answer.heldBack ? FILM_WORDS.held : FILM_WORDS.answer, message: run.answer.text, ink: '#5b3fb0', mark: FILM_WORDS.shortened }),
      notice: run.withheld ? parcel({ kind: FILM_WORDS.withheld, message: run.delivered, ink: '#b3261e', mark: FILM_WORDS.shortened }) : null,
    };
    /* the absent() helper's note: clipped to the answer inside the tool, so it is on the parcel when it leaves */
    const noted = ABSENT.test(answerOf(run));
    if (noted) this.parcels.result.clip(noteCard(this.kit, noteWords(answerOf(run))));
    this.noteTag = noted ? card(noteLabel(FILM_WORDS.noteBy, 'left')) : null;

    /* the standing beside the record; the fairy only when the app turned checking on */
    this.standing = card(standingCard(run));
    this.fairy = checking(run) ? new Fairy(this.kit) : null;
    if (this.fairy) this.set.add(this.fairy);
    this.checkTag = this.fairy ? card(pill(FILM_WORDS.checkReads, GOLD)) : null;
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

  /** Whether a step's lines are flying to the glass: the camera follows them in. */
  flying(p: number): boolean {
    return flying(this.moments, p);
  }

  /** The record's lines coming in to the glass at `p`: past half their flight, or landed. The camera waits for them there. */
  arriving(p: number): readonly Card[] {
    return this.staged.cards.filter((card, i) => card.visible && p >= this.moments[i]!.land - FLIGHT / 2);
  }

  draw(m: Moment3, postman: Postman, model: Hologram) {
    const { p, clock } = m;
    const zoom = m.tall ? 1.22 : 1;
    const show = (c: Card, much: number, at: Vector3, pop = true) => {
      c.position.copy(at);
      c.show(much, pop);
      if (c.visible) c.scale.multiplyScalar(zoom);
    };
    const parcels = this.parcels;
    const delivered = deliveredAt(this.fate);

    /* the model: drops onto its place; while it works, signals run through it; while it waits, it breathes */
    const jm = jump(win(...B.jumpModel, p), RING, MODEL_AT.x, MODEL_AT.z, 0.7);
    model.visible = p > B.jumpModel[0];
    model.position.set(jm.x, jm.y, jm.z);
    model.rotation.y = MODEL_AT.turn;
    model.scale.set(MODEL_AT.size * (1 + jm.squash * 0.5), MODEL_AT.size * (1 - jm.squash), MODEL_AT.size * (1 + jm.squash * 0.5));
    const working = Math.max(span(...B.work1, p), span(...B.work2, p));
    model.draw(working, span(B.fairy[0], B.fairy[1], B.fairy[2], B.fairy[3], p), clock);
    const head = model.middle();

    /* the tools jump in one after another and settle; the called one works when it has the call */
    const n = Math.max(1, this.rack.count);
    const offered = Math.max(span(B.handAsk[0] - 0.02, B.handAsk[0], B.handAsk[1], B.handAsk[1] + 0.06, p), span(B.handResult[0] - 0.02, B.handResult[0], B.handResult[1], B.handResult[1] + 0.06, p));
    this.rack.draw({
      clock,
      jump: (i) => win(lerp(B.jumpTools[0], B.jumpTools[1] - 0.12, i / n), lerp(B.jumpTools[0] + 0.12, B.jumpTools[1], i / n), p),
      offered,
      work: span(...B.toolWork, p),
      worked: win(B.toolWork[0], B.toolWork[3], p),
      failed: this.run.tool.kind === 'threw',
    });

    /* the postman: jumps in last, salutes, then walks his round; he holds a parcel whenever he has one */
    const gait = this.walk.at(p);
    const jp = jump(win(...B.jumpPostman, p), RING, HOME[0], HOME[1], 0.9);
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
      breath: clock * 1.7,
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
    /* a tag hangs on whichever side keeps the model, the tools and his face clear (under, on a phone) */
    const keepOut = [{ at: head, r: 0.3 }, { at: head.clone().setY(0.05), r: 0.18 }, ...this.rack.bodies(), { at: crown.clone().addScaledVector(m.up, -0.12), r: 0.13 }];
    const place = (one: Parcel, at: Vector3, much: number, prefer: readonly Hang[] = ['right', 'left', 'over', 'under'], label = much) =>
      one.place(at, much, m.right, m.up, zoom, m.tall ? 'under' : one.clearSide(at, m.right, m.up, zoom, keepOut, prefer), label);
    const into = (from: Vector3, to: Vector3, beat: readonly number[]) => from.clone().lerp(to, ease.inOut(win(beat[0]!, beat[1]!, p)));
    /* your question leaves the screen as light and lands in his hand; a tag folds away as its parcel is handed in */
    const handed = (beat: readonly number[]) => 1 - win(beat[0]!, beat[0]! + 0.04, p);
    place(parcels.ask, into(carry, head, B.handAsk), holds[0]!, undefined, holds[0]! * handed(B.handAsk));
    place(parcels.call, into(carry, this.rack.over(), B.handTool), holds[1]!, undefined, holds[1]! * handed(B.handTool));
    const result = win(...B.result, p) * (1 - win(B.handResult[1] - 0.02, B.handResult[1], p));
    const resultAt = into(this.rack.over(), carry, B.takeResult).lerp(head, ease.inOut(win(B.handResult[0], B.handResult[1], p)));
    /* with a note clipped on, the note's label speaks at the tool; the tag shows once he has the parcel */
    const tagged = this.noteTag ? win(B.takeResult[1], B.takeResult[1] + 0.04, p) : 1;
    place(parcels.result, resultAt, result, ['left', 'right', 'over', 'under'], result * tagged * handed(B.handResult));
    if (this.noteTag) {
      const at = resultAt.clone().addScaledVector(m.up, 0.06);
      const [w, h] = [this.noteTag.w * zoom, this.noteTag.h * zoom];
      show(this.noteTag, result * (1 - win(B.takeResult[0], B.takeResult[1], p)), at.addScaledVector(m.right, w / 2 - TIP * zoom).addScaledVector(m.up, h / 2), false);
    }
    const swap = this.fate === 'withheld' ? win(B.standing[0], B.standing[1], p) : 0;
    const out = into(carry, SCREEN_IN, [delivered - 0.03, delivered]);
    const toYou: readonly Hang[] = this.fate === 'out' ? ['right', 'left', 'over', 'under'] : ['left', 'right', 'over', 'under'];
    place(parcels.answer, out, holds[3]! * (1 - swap), toYou, holds[3]! * (1 - swap) * folded);
    if (parcels.notice) place(parcels.notice, out, holds[3]! * swap, ['left', 'right', 'over', 'under'], holds[3]! * swap * folded);

    /* the model's thinking and its words: violet and dashed, never on the record as they are said; over the model,
       leaning away from the postman so they never sit on his cap */
    const top = model.top();
    const away = Math.sign(top.clone().sub(crown).dot(m.right)) || 1;
    const over = (c: Card, lean: number) => top.clone().addScaledVector(m.up, (c.h * zoom) / 2).addScaledVector(m.right, away * lean * c.w * zoom);
    show(this.think, working, over(this.think, 0.2).addScaledVector(m.up, Math.sin(clock * 1.6) * 0.02));
    show(this.request, span(...B.request, p), over(this.request, 0.28));
    show(this.answer, span(...B.answer, p), over(this.answer, 0.28));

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
