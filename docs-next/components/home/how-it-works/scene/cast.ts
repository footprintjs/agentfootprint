/**
 * One run on the set: what the run's data puts there (its tools, its record's lines, its messages, its plan and its
 * standing) and where each of them is at every moment. Built again when another run is picked; freed with `dispose`.
 *
 * The roles hold in every frame: the framework (the agent with the wand) carries every message and is the only one
 * that writes the record; the model only reads and speaks, and its words stay violet and dashed; a tool wakes only
 * when the framework brings it a call; the check reads only the record.
 */
import { Group, Vector3, type Plane } from 'three';
import { BADGE, STANDING_WORDS, plainCall, plainLine, plainStanding, plainValues, toolNameOf } from '../copy';
import type { HowRun } from '../types';
import { AgentFigure } from './agent';
import { packet, planBoard, standingCard, tag, type PlanBoard } from './boards';
import { namePlate, speech, thought } from './bubbles';
import type { Card } from './card';
import type { Chat } from './chat';
import { Kit } from './kit';
import { FILM_WORDS } from './labels';
import { markOf } from './marks';
import { ease, span, win } from './math';
import { MARK, GOLD, MODEL, STANDING_TINT, VOICE } from './palette';
import { Parcel } from './parcel';
import type { Glass } from './record';
import { B, deliveredAt, fateOf, flickAt, landings, walkOf, type Fate } from './script';
import { GLASS_FOOT, HOME, MODEL_AT, STAGE, besideTool, boardAt, seatOf } from './set';
import { ToolFigure } from './tools';
import type { ModelFigure } from './model';

/** What a frame knows besides the run: the cursor, the clock, the screen's shape and the camera's axes. */
export interface Moment {
  readonly p: number;
  readonly clock: number;
  readonly tall: boolean;
  readonly right: Vector3;
  readonly up: Vector3;
  /** How far the set has risen out of the light (0 not yet, 1 standing). */
  readonly risen: number;
}

const field = (run: HowRun, id: string, key: string) => run.entries.find((e) => e.id === id)?.fields.find(([k]) => k === key)?.[1] ?? '';
const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

/**
 * Moves `card` the least it must (along the screen, or down it) to cover none of `others`, as the camera sees them
 * face on.
 */
function aside(card: Card, others: readonly Card[], right: Vector3, up: Vector3) {
  if (!card.visible) return;
  const shown = others.filter((other) => other.visible);
  const home = card.position.clone();
  const gap = new Vector3();
  const clear = () =>
    shown.every((other) => {
      gap.subVectors(card.position, other.position);
      const wide = (card.w * card.scale.x + other.w * other.scale.x) / 2 + 0.03 - Math.abs(gap.dot(right));
      const tall = (card.h * card.scale.y + other.h * other.scale.y) / 2 + 0.015 - Math.abs(gap.dot(up));
      return wide <= 0 || tall <= 0;
    });
  for (let d = 0; d <= 2; d += 0.03)
    for (const [x, y] of [[-d, 0], [d, 0], [0, -d]] as const) {
      card.position.copy(home).addScaledVector(right, x).addScaledVector(up, y);
      if (clear()) return;
    }
  card.position.copy(home);
}

const QUESTION_AT = v3(HOME[0], 1.12, HOME[1]);
const PACKET_AT = v3(STAGE.x - 1.4, 0.98, STAGE.z + 0.42);
const THOUGHT_AT = v3(STAGE.x + 0.3, 1.34, STAGE.z - 0.3);
const SAY_AT = v3(STAGE.x - 0.62, 1.04, STAGE.z + 0.02);
/** Where your question arrives, and where the model's words appear: the scene sends sparks to and from them. */
export const ARRIVES = QUESTION_AT;
export const SPEAKS = SAY_AT;
const AGENT_SIZE = 1.45;
const TOOL_SIZE = 1.55;

export class Cast {
  readonly kit: Kit;
  readonly set = new Group();
  readonly labels = new Group();
  /** Every card that turns to the camera. */
  readonly faces: Card[] = [];
  /** The cards the camera keeps on screen while they show. */
  readonly framed: Card[] = [];
  readonly fate: Fate;
  private readonly tools: ToolFigure[];
  private readonly plates: { card: Card; at: () => Vector3 }[] = [];
  private readonly toolSpot: readonly [number, number];
  private readonly walk: ReturnType<typeof walkOf>;
  private readonly whens: number[];
  private readonly question: Card;
  private readonly packets: Card[];
  private readonly think: Card;
  private readonly request: Card;
  private readonly answer: Card;
  private readonly callParcel: Parcel;
  private readonly resultParcel: Parcel;
  private readonly heldTag: Card;
  private readonly withheldTag: Card;
  private readonly plan: PlanBoard;
  private readonly standing: Card;
  private readonly checkTag: Card;

  constructor(
    readonly run: HowRun,
    rise: Plane,
    private readonly glass: Glass,
  ) {
    this.kit = new Kit(rise);
    this.fate = fateOf(run);
    const card = <C extends Card>(c: C): C => {
      this.faces.push(c);
      this.framed.push(c);
      this.labels.add(c);
      return c;
    };

    /* the record's lines, each at its stage's commit */
    this.whens = landings(run.entries);
    glass.write(run.entries.map((entry, i) => ({ id: entry.id, from: entry.from, text: plainLine(entry, run), badge: BADGE[entry.from], mark: markOf(entry, run), when: this.whens[i]! })));

    /* the tools: every registered one, asleep at the table's edge; the one the model calls takes the first seat */
    const called = toolNameOf(run);
    const names = [...new Set(run.calls.flatMap((call) => call.tools))].sort((a, b) => Number(b === called) - Number(a === called));
    this.tools = names.map((name, i) => {
      const tool = new ToolFigure(this.kit, name);
      const [x, z] = seatOf(i);
      tool.position.set(x, 0, z);
      tool.scale.setScalar(TOOL_SIZE);
      this.set.add(tool);
      this.faces.push(...tool.cards);
      this.plates.push({ card: card(namePlate(name, tool.tone)), at: () => v3(x, 0.07, z + 0.3) });
      return tool;
    });
    this.toolSpot = besideTool(seatOf(0));
    this.walk = walkOf(this.toolSpot);
    this.plates.push({ card: card(namePlate(FILM_WORDS.model, MODEL)), at: () => v3(MODEL_AT[0], 0.08, MODEL_AT[1] + 0.48) });

    /* what is said and carried */
    this.question = card(speech(field(run, 'history[0]', 'content'), 'person', FILM_WORDS.yourWords));
    this.packets = run.calls.slice(0, 2).map((call) => card(packet(call)));
    this.think = card(thought(FILM_WORDS.thinking));
    const asked = run.entries.find((e) => e.from === 'model')?.fields.find(([k]) => k === 'toolCalls')?.[1] ?? '';
    this.request = card(speech(plainCall(asked), 'model', FILM_WORDS.modelWords));
    this.answer = card(speech(plainValues(run.answer.text), 'model', FILM_WORDS.modelWords));
    this.callParcel = new Parcel(this.kit, FILM_WORDS.call, asked, MODEL);
    const kind = run.tool.kind === 'threw' ? FILM_WORDS.failed : run.tool.kind === 'absent' ? FILM_WORDS.absent : FILM_WORDS.result;
    const said = field(run, 'history[2]', 'content') || run.tool.text;
    this.resultParcel = new Parcel(this.kit, kind, said, run.tool.kind === 'threw' ? MARK.fail : run.tool.kind === 'absent' ? MARK.gap : VOICE.tool);
    for (const parcel of [this.callParcel, this.resultParcel]) {
      this.set.add(parcel);
      card(parcel.label);
    }
    this.heldTag = card(tag(FILM_WORDS.heldBack, GOLD));
    this.withheldTag = card(tag(FILM_WORDS.withheld, MARK.fail, '#ffffff'));

    /* the boards beside the record */
    this.plan = planBoard(run);
    card(this.plan.board);
    for (const stamp of this.plan.stamps) card(stamp.card);
    this.standing = card(standingCard(run));
    this.checkTag = card(tag(FILM_WORDS.checkReads, GOLD));
  }

  /**
   * The framework's name plates, which walk with it: with its job written under its name while it waits at home, and
   * its name alone (narrow enough to pass the others' plates) once it carries.
   */
  plateFor(agent: AgentFigure) {
    const at = () => v3(agent.position.x, 0.05, agent.position.z + 0.3);
    for (const plate of [namePlate(FILM_WORDS.framework, GOLD, FILM_WORDS.frameworkJob), namePlate(FILM_WORDS.framework, GOLD)]) {
      this.faces.push(plate);
      this.framed.push(plate);
      this.labels.add(plate);
      this.plates.push({ card: plate, at });
    }
  }

  draw(m: Moment, agent: AgentFigure, model: ModelFigure) {
    const { p, clock } = m;
    const board = Math.max(span(...B.plan, p), win(...B.standing, p) * (1 - win(...B.away, p)));
    const zoom = m.tall ? 1.22 : 1;
    const show = (c: Card, much: number, at: Vector3, pop = true) => {
      c.position.copy(at);
      c.show(much, pop);
      if (c.visible) c.scale.multiplyScalar(zoom);
    };

    /* the framework walks, faces what it is busy with, and flicks its wand for every line it writes */
    const step = this.walk(p);
    const busy = step.moving > 0.05 ? step.heading : p > 3.7 && p < 5.1 ? Math.atan2(STAGE.x + 1 - step.x, STAGE.z + 0.8 - step.z) : p > 2.3 && p < 6.1 ? Math.atan2(MODEL_AT[0] - step.x, MODEL_AT[1] - step.z) : 0.25;
    agent.scale.setScalar(AGENT_SIZE);
    agent.pose({ x: step.x, z: step.z, turn: busy, moving: step.moving, flick: flickAt(this.whens, p), clock });
    agent.updateMatrixWorld(true);
    const hands = agent.hands();

    /* the model reads, thinks and speaks; it dims while the check reads the record */
    const thinking = Math.max(span(...B.think1, p), span(...B.think2, p));
    const speaking = Math.max(span(B.request[0], B.request[1], B.request[1] + 0.06, B.request[1] + 0.1, p), span(B.answer[0], B.answer[1], B.answer[1] + 0.06, B.answer[1] + 0.1, p));
    model.draw(clock, thinking, speaking, win(...B.dim, p) * (1 - win(...B.away, p)), m.risen);

    /* the tools sleep; the called one wakes for its call and sleeps again */
    this.tools.forEach((tool, i) => tool.draw(clock, i === 0 ? ease.inOut(span(...B.wake, p)) : 0, m.risen));

    /* name plates, while the cast is on stage; the framework's slides aside from any it would cover */
    const plated = win(1.46, 1.56, p) * (1 - win(5.98, 6.06, p));
    const walking = win(2.12, 2.2, p);
    const [job, name] = this.plates.slice(-2);
    for (const plate of this.plates) show(plate.card, plate === job ? plated * (1 - walking) : plate === name ? plated * walking : plated, plate.at(), false);
    for (const mine of [job, name]) if (mine) aside(mine.card, this.plates.slice(0, -2).map((plate) => plate.card), m.right, m.up);

    /* your question: it arrives from the laptop, and the framework takes it */
    const asked = span(B.askIn[0], B.askIn[1], B.askTaken[0], B.askTaken[1], p);
    const taken = ease.in(win(...B.askTaken, p));
    show(this.question, asked, QUESTION_AT.clone().lerp(hands, taken));

    /* call 1 and call 2: what the model sees, put together by the framework and taken to the model */
    this.packets.forEach((one, i) => {
      const [a, b, c, d] = i ? B.packet2 : B.packet1;
      const near = i ? 1 : ease.inOut(win(2.18, 2.42, p));
      const at = hands.clone().add(v3(-0.9, 0.55, 0)).lerp(PACKET_AT, near);
      show(one, span(a, b, c, d, p), at.lerp(v3(MODEL_AT[0], 0.7, MODEL_AT[1]), ease.in(win(c, d, p))));
    });
    show(this.think, thinking, THOUGHT_AT.clone().setY(THOUGHT_AT.y + Math.sin(clock * 1.6) * 0.02));

    /* the model's request: words first, then a parcel the framework carries to the tool and hands in */
    const said = span(...B.request, p);
    show(this.request, said, SAY_AT.clone().lerp(hands, ease.in(win(B.request[2], B.request[3], p))));
    const handIn = ease.inOut(win(...B.handIn, p));
    const toolTop = v3(seatOf(0)[0], 0.55, seatOf(0)[1]);
    this.callParcel.place(hands.clone().lerp(toolTop, handIn), win(...B.callParcel, p) * (1 - win(B.handIn[1] - 0.03, B.handIn[1], p)), clock);

    /* the tool's answer: it comes out of the tool, the framework takes it, and later puts it in call 2 */
    const out = win(...B.resultParcel, p);
    const back = ease.inOut(win(...B.resultTaken, p));
    const inside = ease.in(win(...B.intoPacket, p));
    const working = span(B.work[0], B.work[1], B.work[1], B.work[1] + 0.02, p);
    this.resultParcel.place(toolTop.clone().setY(0.62 + working * 0.05).lerp(hands, back).lerp(PACKET_AT, inside), out * (1 - inside), clock);

    /* the model's answer: out to you as written (a–c), held back until the checks pass (d), or withheld (e) */
    const leave = this.fate === 'out' ? B.outNow : B.outAfterCheck;
    const going = this.fate === 'withheld' ? 0 : ease.in(win(leave[0], leave[1], p));
    const tall = m.tall ? 1 - board : 1;
    show(this.answer, win(...B.answer, p) * (1 - going) * (1 - win(...B.away, p)) * tall, SAY_AT);
    const held = this.fate === 'out' ? 0 : win(...B.heldTag, p) * (1 - going) * (1 - win(...B.away, p)) * tall;
    const beside = this.answer.w / 2 + this.heldTag.w / 2 + 0.04;
    show(this.heldTag, this.fate === 'withheld' ? held * (1 - win(...B.withheldTag, p)) : held, SAY_AT.clone().addScaledVector(m.right, beside * zoom));
    show(this.withheldTag, this.fate === 'withheld' ? win(...B.withheldTag, p) * (1 - win(...B.away, p)) * tall : 0, SAY_AT.clone().addScaledVector(m.up, -0.02).addScaledVector(m.right, beside * zoom));

    /* your app's plan, and each decision's stamp as its line is written */
    const planAt = boardAt('left', this.plan.board.w * zoom, this.plan.board.h * zoom, m.tall, this.glass.top);
    const planShown = span(...B.plan, p);
    show(this.plan.board, planShown, planAt, false);
    for (const stamp of this.plan.stamps) {
      const at = this.whens[this.run.entries.findIndex((e) => e.id === stamp.line)] ?? B.plan[1];
      const [ax, ay] = stamp.card.userData.at as [number, number];
      show(stamp.card, win(at + 0.04, at + 0.08, p) * planShown, planAt.clone().addScaledVector(m.right, ax * zoom).addScaledVector(m.up, ay * zoom));
    }

    /* the check: it reads the record, line by line, then gives the standing */
    const standingShown = win(...B.standing, p) * (1 - win(...B.away, p));
    show(this.standing, standingShown, boardAt('right', this.standing.w * zoom, this.standing.h * zoom, m.tall, this.glass.top));
    show(this.checkTag, span(B.scan[0] - 0.04, B.scan[0], B.lit[1], B.lit[1] + 0.06, p), v3(GLASS_FOOT.x, this.glass.top + 0.14, GLASS_FOOT.z + 0.1));
  }

  /** How much line `id` is lit by the check. */
  litFor(id: string, p: number): number {
    return this.run.reasons.some((r) => r.entry === id) ? win(...B.lit, p) * (1 - win(...B.away, p)) : 0;
  }

  /** The chat on the laptop at `p`. */
  chat(p: number, clock: number, still: boolean): Chat {
    const asked = field(this.run, 'history[0]', 'content');
    const sent = p >= B.enter[2];
    const typed = sent ? '' : asked.slice(0, Math.round(asked.length * win(B.type[0], B.type[1], p)));
    const delivered = p >= deliveredAt(this.fate);
    const answer = delivered ? { text: this.run.delivered.split('\n\n---\n\n')[0] ?? '', withheld: this.run.withheld } : null;
    const badge =
      p >= B.standing[1]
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
