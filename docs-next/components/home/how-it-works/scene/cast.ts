/**
 * One run on the set: what the run's data puts there (its tools, its record's lines, its messages, its plan and its
 * standing) and where each of them is at every moment. Built again when another run is picked; freed with `dispose`.
 *
 * The roles hold in every frame: the footprint (the framework) carries every message and is the only one that writes
 * the record; each line is written at the step where its stage commits, and a thread of light runs from that step's
 * print to the line. The brain only reads and answers, and its words stay violet and dashed. A tool moves only when
 * its turn comes. The check reads only the glass.
 */
import { Group, Vector3, type Plane } from 'three';
import { BADGE, STANDING_WORDS, plainCall, plainLine, plainStanding, plainValues, toolNameOf } from '../copy';
import type { HowRun } from '../types';
import { packet, planBoard, standingCard, tag, type PlanBoard } from './boards';
import type { Brain } from './brain';
import { namePlate, speech, thought } from './bubbles';
import type { Card } from './card';
import type { Chat } from './chat';
import type { Footprint } from './footprint';
import { Kit } from './kit';
import { FILM_WORDS } from './labels';
import { markOf } from './marks';
import { ease, span, win } from './math';
import { GOLD, MODEL, STANDING_TINT } from './palette';
import { Parcel, ParcelParts } from './parcel';
import { Prints } from './prints';
import type { Glass } from './record';
import { B, deliveredAt, fateOf, landings, routeOf, stampsOf, threadRun, type Fate } from './script';
import { BRAIN, HOME, LAPTOP } from './set';
import { Threads } from './threads';
import { ToolRack } from './tools';
import { Walk } from './walk';

/** What a frame knows besides the run: the cursor, the clock, the screen's shape and the camera's axes. */
export interface Moment {
  readonly p: number;
  readonly clock: number;
  readonly tall: boolean;
  readonly right: Vector3;
  readonly up: Vector3;
}

const field = (run: HowRun, id: string, key: string) => run.entries.find((e) => e.id === id)?.fields.find(([k]) => k === key)?.[1] ?? '';
const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** The brain's head, where what it is given goes in and where its words come from. */
const HEAD = v3(BRAIN.x, 0.75, BRAIN.z + 0.15);
const BOARD_AT = v3(BRAIN.x + 0.15, 1.92, BRAIN.z + 0.55);
const THOUGHT_AT = v3(BRAIN.x + 0.15, 1.62, BRAIN.z + 0.3);
const SAY_AT = v3(BRAIN.x + 0.95, 1.36, BRAIN.z + 0.5);
/** Where the laptop's screen takes what reaches you. */
const SCREEN_IN = v3(LAPTOP.x + 0.2, 0.6, LAPTOP.z - 0.2);

export class Cast {
  readonly kit: Kit;
  readonly set = new Group();
  readonly labels = new Group();
  /** Every card that turns to the camera. */
  readonly faces: Card[] = [];
  /** The cards the camera keeps on screen while they show. */
  readonly framed: Card[] = [];
  /** The parcels' tags: they go where the footprint goes, so the camera keeps them only when they are near the shot. */
  readonly tags: Card[] = [];
  readonly fate: Fate;
  private readonly rack: ToolRack;
  private readonly plates: { readonly card: Card; readonly at: () => Vector3 }[] = [];
  private readonly walk: Walk;
  private readonly prints: Prints;
  private readonly threads: Threads;
  private readonly whens: number[];
  private readonly packets: Card[];
  private readonly think: Card;
  private readonly request: Card;
  private readonly answer: Card;
  private readonly parcels: { readonly ask: Parcel; readonly bundle: Parcel; readonly call: Parcel; readonly result: Parcel; readonly answer: Parcel; readonly notice: Parcel | null };
  private readonly plan: PlanBoard;
  private readonly standing: Card;
  private readonly checkTag: Card;
  private readonly footPlates: [Card, Card];
  /** Where each thread's head is this frame, for the sparks. */
  heads: Vector3[] = [];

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

    /* the record's lines, each at its stage's commit, and the step that writes each stage */
    this.whens = landings(run.entries);
    glass.write(run.entries.map((entry, i) => ({ id: entry.id, from: entry.from, text: plainLine(entry, run), badge: BADGE[entry.from], mark: markOf(entry, run), when: this.whens[i]! })));
    const stamps = stampsOf(run.entries, this.whens);
    this.walk = new Walk(routeOf(this.fate), stamps.map((s) => s.p), 10);
    this.prints = new Prints(this.kit, this.walk.steps);
    const printOf = (line: number) => {
      const stamp = stamps.find((s) => s.lines.includes(line))!;
      const step = this.walk.steps.find((s) => s.writes && s.p === stamp.p)!;
      return v3(step.x, 0, step.z);
    };
    this.threads = new Threads(
      this.kit,
      run.entries.map((_, i) => ({ from: printOf(i), to: glass.anchor(i), out: glass.out(), gate: glass.gate(i), lane: i })),
    );
    this.set.add(this.prints, this.threads);

    /* the tools: every registered one; the one the model calls first */
    const called = toolNameOf(run);
    const names = [...new Set(run.calls.flatMap((call) => call.tools))].sort((a, b) => Number(b === called) - Number(a === called));
    this.rack = new ToolRack(this.kit, names);
    this.set.add(this.rack);
    for (const plate of this.rack.plates) this.plates.push({ card: card(plate.card), at: plate.at });
    this.plates.push({ card: card(namePlate(FILM_WORDS.model, MODEL)), at: () => v3(BRAIN.x + 0.15, 0.05, BRAIN.z + 0.62) });
    this.footPlates = [card(namePlate(FILM_WORDS.framework, GOLD, FILM_WORDS.frameworkJob)), card(namePlate(FILM_WORDS.framework, GOLD))];

    /* what the brain gets, what it says, and what it thinks */
    this.packets = run.calls.slice(0, 2).map((call) => card(packet(call)));
    this.think = card(thought(FILM_WORDS.thinking));
    const asked = run.entries.find((e) => e.from === 'model')?.fields.find(([k]) => k === 'toolCalls')?.[1] ?? '';
    this.request = card(speech(plainCall(asked), FILM_WORDS.modelWords));
    this.answer = card(speech(plainValues(run.answer.text), FILM_WORDS.modelWords));

    /* what the footprint carries, each with its real message on its tag */
    const parts = new ParcelParts(this.kit);
    const parcel = (kind: string, message: string, ink: string) => {
      const one = new Parcel(parts, { kind, message, ink });
      this.set.add(one);
      if (one.tag) {
        this.faces.push(one.tag);
        this.tags.push(one.tag);
        this.labels.add(one.tag);
      }
      return one;
    };
    const kind = run.tool.kind === 'threw' ? FILM_WORDS.failed : run.tool.kind === 'absent' ? FILM_WORDS.absent : FILM_WORDS.result;
    this.parcels = {
      ask: parcel(FILM_WORDS.yourQuestion, field(run, 'history[0]', 'content'), '#9d3a52'),
      bundle: new Parcel(parts, null),
      call: parcel(FILM_WORDS.call, asked, '#5b3fb0'),
      result: parcel(kind, field(run, 'history[2]', 'content') || run.tool.text, run.tool.kind === 'threw' ? '#b3261e' : run.tool.kind === 'absent' ? '#8a5a00' : '#0f6e66'),
      answer: parcel(run.answer.heldBack ? FILM_WORDS.held : FILM_WORDS.answer, run.answer.text, '#5b3fb0'),
      notice: run.withheld ? parcel(FILM_WORDS.withheld, run.delivered, '#b3261e') : null,
    };
    this.set.add(this.parcels.bundle);

    /* the boards beside the record */
    this.plan = planBoard(run);
    card(this.plan.board);
    for (const stamp of this.plan.stamps) card(stamp.card);
    this.standing = card(standingCard(run));
    this.checkTag = card(tag(FILM_WORDS.checkReads, GOLD));
  }

  /**
   * Where a board beside the record goes: right of the glass on a wide screen (the caption has the left, and nothing
   * stands in front of it there), above it on a tall one.
   */
  private boardAt(w: number, h: number, tall: boolean): Vector3 {
    const top = this.glass.top;
    return tall ? this.glass.localToWorld(v3(0, top + 0.14 + h / 2, 0.2)) : this.glass.localToWorld(v3(1.3 + 0.24 + w / 2, top - h / 2, 0.3));
  }

  draw(m: Moment, foot: Footprint, brain: Brain) {
    const { p, clock } = m;
    const zoom = m.tall ? 1.22 : 1;
    const show = (c: Card, much: number, at: Vector3, pop = true) => {
      c.position.copy(at);
      c.show(much, pop);
      if (c.visible) c.scale.multiplyScalar(zoom);
    };

    /* the footprint walks, rocking heel to toe; every step leaves a print */
    const pose = this.walk.at(p);
    foot.pose(pose);
    foot.visible = p > B.rise[0];
    const carry = foot.carry();
    this.prints.draw(p, win(B.rise[1] - 0.04, B.rise[1], p));

    /* the threads: one per line, run out from the print that wrote it */
    this.heads = [];
    this.run.entries.forEach((entry, i) => {
      const when = this.whens[i]!;
      const run = threadRun(when, p);
      const head = this.threads.draw(i, run, run < 1 ? 0.95 : Math.max(0.3 + 0.6 * (1 - win(when, when + 0.25, p)), this.litFor(entry.id, p) * 0.9));
      if (head) this.heads.push(head);
    });

    /* the brain: it lights from inside only while it works, and dims while the check reads the record */
    const working = Math.max(span(...B.work1, p), span(...B.work2, p));
    brain.draw(working, win(...B.dim, p) * (1 - win(...B.away, p)));

    /* the tools: all offered on each call, the called one comes up, works, and goes back */
    const offered = Math.max(span(B.rows1[0] + 0.12, B.rows1[0] + 0.18, B.hand1[1] - 0.04, B.hand1[1], p), span(B.rows2[0] + 0.05, B.rows2[0] + 0.1, B.hand2[1] - 0.03, B.hand2[1], p));
    this.rack.draw({ clock, offered, go: win(...B.toolGo, p) * (1 - win(...B.toolBack, p)), work: span(...B.toolWork, p), failed: this.run.tool.kind === 'threw' });

    /* name plates while the cast is introduced; the footprint's walks with it */
    const plated = span(...B.plates, p);
    for (const plate of this.plates) show(plate.card, plated, plate.at(), false);
    const [job, name] = this.footPlates;
    const walking = win(1.7, 1.76, p);
    const under = v3(foot.position.x, 0.04, foot.position.z + 0.3);
    show(job, plated * (1 - walking), under, false);
    show(name, plated * walking, under, false);

    /* your question: from the screen to the footprint's toes, carried to the brain, put in with call 1 */
    const parcels = this.parcels;
    const place = (one: Parcel, at: Vector3, much: number, side: 1 | -1 = 1) => one.place(at, much, m.right, m.up, zoom, m.tall ? 0 : side);
    place(parcels.ask, carry, win(...B.pickAsk, p) * (1 - win(B.gather1[0], B.gather1[1], p)));

    /* call 1 and call 2: what the model gets, gathered round the footprint's parcel and handed to the brain */
    this.packets.forEach((board, i) => {
      const [a, b, c, d] = i ? B.gather2 : B.gather1;
      const [h0, h1] = i ? B.hand2 : B.hand1;
      const into = ease.in(win(h0, h1, p));
      show(board, span(a, b, c, d, p), BOARD_AT.clone().lerp(HEAD, into));
      /* it folds small as it goes in */
      if (board.visible) board.scale.multiplyScalar(1 - 0.8 * into);
    });
    const bundled = (g: readonly number[], h: readonly number[]) => win(g[0]!, g[1]!, p) * (1 - win(h[1]! - 0.02, h[1]!, p));
    const bundleAt = (h: readonly number[]) => carry.clone().lerp(HEAD, ease.inOut(win(h[0]!, h[1]!, p)));
    const second = p > (B.gather1[3] + B.gather2[0]) / 2;
    place(parcels.bundle, bundleAt(second ? B.hand2 : B.hand1), second ? bundled(B.gather2, B.hand2) : bundled(B.gather1, B.hand1));
    show(this.think, working, THOUGHT_AT.clone().setY(THOUGHT_AT.y + Math.sin(clock * 1.6) * 0.02));

    /* the model's request: words first, which the footprint takes as a parcel to the tool and hands in */
    show(this.request, span(...B.request, p), SAY_AT);
    const toTool = ease.inOut(win(...B.handTool, p));
    place(parcels.call, carry.clone().lerp(this.rack.over(), toTool), win(...B.pickRequest, p) * (1 - win(B.handTool[1] - 0.03, B.handTool[1], p)));

    /* the tool's answer: out of the tool, onto the footprint's toes, and in with call 2 */
    const taken = ease.inOut(win(...B.takeResult, p));
    place(parcels.result, this.rack.over().lerp(carry, taken), win(...B.result, p) * (1 - win(B.gather2[0], B.gather2[1], p)));

    /* the model's answer: to you as written (a–c), held back until the checks pass (d), or withheld (e) */
    show(this.answer, span(B.answer[0], B.answer[1], B.pickAnswer[0], B.pickAnswer[1], p), SAY_AT);
    const delivered = deliveredAt(this.fate);
    const inScreen = ease.in(win(delivered - 0.03, delivered, p));
    const noticeFrom = B.withheldTag[0];
    const swap = this.fate === 'withheld' ? win(noticeFrom, B.withheldTag[1], p) : 0;
    /* by the record, the tag hangs on the side away from the glass */
    const side = this.fate !== 'out' && p > B.pickAnswer[1] + 0.2 ? -1 : 1;
    place(parcels.answer, carry.clone().lerp(SCREEN_IN, inScreen), win(...B.pickAnswer, p) * (1 - swap) * (1 - win(delivered - 0.01, delivered, p)), side);
    if (parcels.notice) place(parcels.notice, carry.clone().lerp(SCREEN_IN, inScreen), swap * (1 - win(delivered - 0.01, delivered, p)), side);

    /* your app's plan, and each decision's stamp as its line is written */
    const planAt = this.boardAt(this.plan.board.w * zoom, this.plan.board.h * zoom, m.tall);
    const planShown = span(...B.plan, p);
    show(this.plan.board, planShown, planAt, false);
    for (const stamp of this.plan.stamps) {
      const at = this.whens[this.run.entries.findIndex((e) => e.id === stamp.line)] ?? B.plan[1];
      const [ax, ay] = stamp.card.userData.at as [number, number];
      show(stamp.card, win(at + 0.04, at + 0.08, p) * planShown, planAt.clone().addScaledVector(m.right, ax * zoom).addScaledVector(m.up, ay * zoom));
    }

    /* the check: it reads the glass, line by line, then gives the standing */
    const standingShown = win(...B.standing, p) * (1 - win(...B.away, p));
    show(this.standing, standingShown, this.boardAt(this.standing.w * zoom, this.standing.h * zoom, m.tall));
    show(this.checkTag, span(B.scan[0] - 0.04, B.scan[0], B.lit[1], B.lit[1] + 0.06, p), this.glass.localToWorld(v3(0, this.glass.top + 0.16, 0.1)));
  }

  /** How much line `id` is lit by the check. */
  litFor(id: string, p: number): number {
    return this.run.reasons.some((r) => r.entry === id) ? win(...B.lit, p) * (1 - win(...B.away, p)) : 0;
  }

  /** Where your question leaves the screen, and where it lands. */
  asked(): [Vector3, Vector3] {
    return [SCREEN_IN.clone().setY(0.9), v3(HOME[0], 0.85, HOME[1])];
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

