/**
 * One run on the set: what the run's data puts there (its tools, its record's lines, its messages, its standing) and
 * where each of them is at every moment. Built again when another run is picked; freed with `dispose`.
 *
 * The roles hold in every frame. The postman (the framework) carries every message and is the only one who writes the
 * record: a step's lines show on the record's header as pending while he writes them, and turn written when the step
 * commits, their light rising from him to the header. The model only reads and answers, and its words stay violet and
 * dashed. A tool moves only when its turn comes; a note its own code (the agentfootprint helper) clips to its answer
 * is on the parcel when it leaves the tool, never added by him. The fairy (the check) comes only when the app turned
 * checking on, and only reads the record. A tag never covers the model or a tool when it has a clear side.
 */
import { Group, Vector3 } from 'three';
import {
  Fairy,
  GOLD,
  Materials,
  Parcel,
  ParcelParts,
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
  type Label,
  type LedgerRow,
  type Moment,
  type Postman,
  type Tick,
} from '../../cinematic';
import { BADGE, STANDING_WORDS, plainCall, plainLine, plainStanding, plainValues, toolNameOf } from '../copy';
import type { HowRun } from '../types';
import { FILM_WORDS, packetRows, unreadMarkOf } from './labels';
import { markOf } from './marks';
import { HOME, LAPTOP, MODEL_AT, POOL, TOOL_SEATS, TOOL_SIZE, TOOL_SIZES } from './places';
import { B, checking, deliveredAt, fateOf, routeOf, schedule, ticksOf, type Fate } from './script';
import { standingFoot } from './standing';
import { STANDING_TINT, VOICE } from './tones';

/** What a frame knows besides the run: the cursor, the clock, the screen's shape and the camera. */
export interface Moment3 {
  readonly p: number;
  readonly clock: number;
  readonly tall: boolean;
  readonly right: Vector3;
  readonly up: Vector3;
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
  /** When each of the record's lines is written and turns written on the header. */
  readonly moments: readonly Moment[];
  /** The record's lines as the header shows them, and the standing under them. */
  readonly rows: readonly LedgerRow[];
  readonly foot: HTMLElement;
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
  readonly fairy: Fairy | null;
  /** "The check reads only the record", under the fairy. */
  readonly checkTag: Card | null;
  readonly ticks: readonly (Tick | undefined)[];
  /** Where a line is being written this frame (his cap): for the sparks. */
  writing: Vector3[] = [];
  /** Where each line's light leaves from: his cap, or the model for the model's own reply (the call stage's lines). */
  readonly fromModel: readonly boolean[];
  /** The model's top, this frame: where its reply's light leaves from. */
  readonly modelTop = new Vector3();

  constructor(readonly run: HowRun) {
    this.fate = fateOf(run);
    const card = <C extends Card>(c: C): C => {
      this.faces.push(c);
      this.framed.push(c);
      this.labels.add(c);
      return c;
    };

    /* the record's lines: pending on the header while their step writes them, written at its commit */
    this.moments = schedule(run.entries);
    this.fromModel = run.entries.map((entry) => entry.stage === 'call-llm');
    this.ticks = ticksOf(run);
    this.rows = run.entries.map((entry) => ({ id: entry.id, from: entry.from, badge: BADGE[entry.from], quoted: entry.from === 'model', text: plainLine(entry, run), mark: markOf(entry, run), unread: unreadMarkOf(entry) }));
    this.foot = standingFoot(run);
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

    /* the fairy only when the app turned checking on; she reads the header, so the camera does not frame her */
    this.fairy = checking(run) ? new Fairy(this.kit) : null;
    if (this.fairy) this.set.add(this.fairy);
    this.checkTag = this.fairy ? pill(FILM_WORDS.checkReads, GOLD) : null;
    if (this.checkTag) {
      this.faces.push(this.checkTag);
      this.labels.add(this.checkTag);
    }
  }

  /** How much the postman is walking under the following light: from his landing until the film goes back to the laptop. */
  follow(p: number): number {
    return span(B.jumpPostman[1] - 0.05, B.jumpPostman[1] + 0.05, deliveredAt(this.fate) + 0.3, deliveredAt(this.fate) + 0.5, p);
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

    /* he writes each line as the run shows it was written: a spark at his cap (it shows on the header, pending) */
    const crown = postman.crown();
    this.modelTop.copy(model.top());
    this.writing = this.moments.flatMap((mo, i) => (p >= mo.up - 0.01 && p < mo.up + 0.03 ? [(this.fromModel[i] ? this.modelTop : crown).clone()] : []));

    /* name plates while the cast is introduced; his says what he does */
    const plated = span(...B.plates, p);
    for (const plate of this.plates) show(plate.card, plated, plate.at(), false);
    show(this.footPlate, plated, v3(postman.position.x, 0.02, postman.position.z + 0.32), false);

    /* the parcels: each with its real message, carried in his hand from where it starts to where it goes */
    /* on a phone the answer he holds keeps its tag folded while the check reads the header */
    const folded = m.tall ? 1 - span(B.answer[3], B.answer[3] + 0.06, B.standing[1], B.standing[1] + 0.06, p) : 1;
    /* a tag hangs on whichever side keeps the model, the tools and him clear, on a phone too; his face counts most,
       then his body (his chest and his legs, as two discs from his feet to his cap) */
    /* the model's thinking and its words: violet and dashed, over the model, leaning away from the postman so they
       never sit on his cap. A bubble is what the model says; the record keeps its reply only when the call ends */
    const top = model.top();
    const away = Math.sign(top.clone().sub(crown).dot(m.right)) || 1;
    const over = (c: Card, lean: number) => top.clone().addScaledVector(m.up, (c.h * zoom) / 2).addScaledVector(m.right, away * lean * c.w * zoom);
    const bubbles: readonly (readonly [Card, number, Vector3])[] = [
      [this.think, working, over(this.think, 0.2).addScaledVector(m.up, Math.sin(clock * 1.6) * 0.02)],
      [this.request, span(...B.request, p), over(this.request, 0.28)],
      [this.answer, span(...B.answer, p), over(this.answer, 0.28)],
    ];
    /* a bubble that shows is kept clear too: three discs along its lower half */
    const spoken = bubbles
      .filter(([, much]) => much > 0.05)
      .flatMap(([bubble, , at]) => [-1, 0, 1].map((k) => ({ at: at.clone().addScaledVector(m.right, (k * bubble.w * zoom) / 3).addScaledVector(m.up, (-bubble.h * zoom) / 4), r: (bubble.h * zoom) / 2, weight: 2 })));
    const height = crown.y - postman.position.y;
    const body = (k: number, r: number) => ({ at: postman.position.clone().setY(postman.position.y + height * k), r: height * r, weight: 3 });
    const keepOut = [
      { at: head, r: 0.3 },
      { at: head.clone().setY(0.05), r: 0.18 },
      ...this.rack.bodies(),
      { at: crown.clone().addScaledVector(m.up, -0.12), r: 0.13, weight: 8 },
      body(0.58, 0.2),
      body(0.24, 0.16),
      ...spoken,
    ];
    const place = (one: Parcel, at: Vector3, much: number, prefer: readonly Hang[] = ['right', 'left', 'over', 'under'], label = much) =>
      one.place(at, much, m.right, m.up, zoom, one.clearSide(at, m.right, m.up, zoom, keepOut, prefer), label);
    const into = (from: Vector3, to: Vector3, beat: readonly number[]) => from.clone().lerp(to, ease.inOut(win(beat[0]!, beat[1]!, p)));
    /* your question leaves the screen as light and lands in his hand; a tag folds away as its parcel is handed in */
    const handed = (beat: readonly number[]) => 1 - win(beat[0]!, beat[0]! + 0.04, p);
    place(parcels.ask, into(carry, head, B.handAsk), holds[0]!, undefined, holds[0]! * handed(B.handAsk));
    place(parcels.call, into(carry, this.rack.over(), B.handTool), holds[1]!, undefined, holds[1]! * handed(B.handTool));
    const result = win(...B.result, p) * (1 - win(B.handResult[1] - 0.02, B.handResult[1], p));
    const resultAt = into(this.rack.over(), carry, B.takeResult).lerp(head, ease.inOut(win(B.handResult[0], B.handResult[1], p)));
    /* the tag shows once he has carried the parcel away from the tool, so it never hangs over the tool; with a note
       clipped on, the note's label speaks at the tool before that */
    const tagged = win(B.takeResult[1] + 0.05, B.takeResult[1] + 0.1, p);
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

    for (const [bubble, much, at] of bubbles) show(bubble, much, at);
  }

  /** When the standing shows under the record: after the check read it, or (no checking) once the answer is out. */
  get standingAt(): readonly [number, number] {
    return this.fairy ? B.standing : B.standingOut;
  }

  /** How much line `i` is lit by the standing's reasons: from the standing on, to the end. */
  litFor(i: number, p: number): number {
    const id = this.run.entries[i]?.id;
    const [from, to] = this.standingAt;
    /* only a line the check reads can be a reason; one it does not read never lights */
    if (!this.run.entries[i]?.read) return 0;
    return this.run.reasons.some((r) => r.entry === id) ? win(from, to + 0.05, p) : 0;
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
    this.kit.dispose();
    this.set.removeFromParent();
    this.labels.removeFromParent();
  }
}
