/**
 * The lines a step writes, staged in the air above their writer (`crown`) while the step runs, and committed to the glass when it
 * ends: the engine's own law (a stage's writes are staged as it runs and land in the record at its commit). Each line
 * rises over the writer at the moment the run shows it was written, in light, with its badge; quoted words dashed
 * and dimmer. At the commit the step's lines fly, one after another, to their places on the glass and land there.
 * Every line here is a line the glass holds, with its words: nothing is staged that does not land.
 */
import { Quaternion, Vector3 } from 'three';
import type { Card } from '../look/card';
import { ease, win } from '../motion/math';
import { rowCard, type Row } from './glass';
import { FLIGHT, type Moment } from './timing';

/** How big a line stands in the air, against its size on the glass, and the gap between two. */
const AIR = 0.72;
const GAP = 0.03;

export interface Air {
  readonly p: number;
  readonly right: Vector3;
  readonly up: Vector3;
  /** The camera's turn: a line in the air faces it. */
  readonly view: Quaternion;
  readonly zoom: number;
}

export class Staged {
  readonly cards: Card[];
  /** The model's words stand dimmer. */
  private readonly dim: number[];

  constructor(
    rows: readonly Omit<Row, 'when' | 'tick'>[],
    private readonly moments: readonly Moment[],
  ) {
    this.cards = rows.map((row) => rowCard(row, true));
    this.dim = rows.map((row) => (row.quoted ? 0.85 : 1));
  }

  /**
   * Places every line at `a.p`: over `crown` while staged, on its way to `slot(i)` while it flies. Hands back where a
   * line is being written now, for the sparks.
   */
  draw(a: Air, crown: Vector3, slot: (i: number) => { readonly at: Vector3; readonly turn: Quaternion }): Vector3[] {
    const { p } = a;
    const size = AIR * a.zoom;
    const shown = this.moments.map((m) => ease.out(win(m.up, m.up + 0.03, p)));
    const written: Vector3[] = [];
    this.cards.forEach((card, i) => {
      const m = this.moments[i]!;
      const fly = win(m.land - FLIGHT, m.land, p);
      card.visible = shown[i]! > 0.01 && p < m.land;
      if (!card.visible) return;
      /* the step's later lines stand under it, nearest his cap */
      let lift = 0.1 + (card.h * size) / 2;
      this.moments.forEach((other, j) => {
        if (j > i && other.step === m.step && p < other.land - FLIGHT) lift += shown[j]! * (this.cards[j]!.h * size + GAP);
      });
      const staged = crown.clone().addScaledVector(a.up, lift - 0.08 * (1 - shown[i]!));
      if (shown[i]! < 1) written.push(staged.clone().addScaledVector(a.right, (-card.w * size) / 2));
      const to = slot(i);
      const k = ease.inOut(fly);
      card.position.copy(staged).lerp(to.at, k).addScaledVector(a.up, 0.4 * Math.sin(Math.PI * k));
      card.quaternion.copy(a.view).slerp(to.turn, k);
      card.scale.setScalar(size + (1 - size) * k);
      card.material.opacity = shown[i]! * (1 - win(m.land - 0.015, m.land, p)) * this.dim[i]!;
    });
    return written;
  }

  dispose() {
    for (const card of this.cards) card.dispose();
  }
}
