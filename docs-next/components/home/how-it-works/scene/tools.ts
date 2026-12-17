/**
 * The tools on the table. Every tool the run registered is here the whole film, because every registered tool is
 * offered to the model on each call: each rests at the back or a front corner of the table. The tool whose turn it
 * is slides slowly up beside the brain, does its part, and slides back. A tool nobody calls never moves.
 */
import { Box3, Group, Vector3, type Sprite } from 'three';
import { namePlate } from './bubbles';
import type { Card } from './card';
import { objectFor, type DeskObject } from './desk';
import type { Kit } from './kit';
import { ease, lerp } from './math';
import { MARK, VOICE } from './palette';
import { TOOL_SPOT, seatOf, type Seat } from './set';

interface Tool {
  readonly name: string;
  readonly desk: DeskObject;
  readonly seat: Seat;
  readonly holder: Group;
  readonly glint: Sprite;
  /** How high its top stands. */
  readonly top: number;
}

export interface ToolMoment {
  readonly clock: number;
  /** How much each tool shines while the framework lists it among what the model is offered (0 none, 1 full). */
  readonly offered: number;
  /** How far the called tool has come from its seat to the brain (0 at rest, 1 beside the brain). */
  readonly go: number;
  /** How hard the called tool is at work. */
  readonly work: number;
  /** Whether the call failed: its glint turns red. */
  readonly failed: boolean;
}

export class ToolRack extends Group {
  /** The name plate under each tool, and where it stands. */
  readonly plates: { readonly card: Card; readonly at: () => Vector3 }[] = [];
  private readonly tools: Tool[];

  /** `names`: every registered tool, the one the model calls first. */
  constructor(kit: Kit, names: readonly string[]) {
    super();
    const taken = { lies: 0, stands: 0 };
    this.tools = names.map((name) => {
      const desk = objectFor(kit, name);
      const seat = seatOf(desk.lies, desk.lies ? taken.lies++ : taken.stands++);
      const holder = new Group();
      holder.add(desk.body);
      this.add(holder);
      const top = new Box3().setFromObject(desk.body).max.y;
      const glint = kit.glow('#fff1c8', 0.55, 0);
      glint.position.y = top * 0.6 + 0.05;
      holder.add(glint);
      const tool = { name, desk, seat, holder, glint, top };
      this.plates.push({ card: namePlate(name, VOICE.tool), at: () => holder.position.clone().add(new Vector3(0, 0.02, desk.lies ? 0.42 : 0.3)) });
      return tool;
    });
  }

  draw(m: ToolMoment) {
    this.tools.forEach((tool, i) => {
      const called = i === 0;
      const go = called ? ease.inOut(m.go) : 0;
      const [x, z, turn] = tool.seat;
      tool.holder.position.set(lerp(x, TOOL_SPOT[0], go), 0, lerp(z, TOOL_SPOT[1], go));
      tool.holder.rotation.y = lerp(turn, TOOL_SPOT[2], go);
      tool.desk.work(called ? m.work : 0, m.clock);
      const shine = m.offered * (0.75 + 0.25 * Math.sin(m.clock * 3 + i * 1.3));
      tool.glint.material.color.set(called && m.failed && m.work > 0.01 ? MARK.fail : '#fff1c8');
      tool.glint.material.opacity = Math.max(0.5 * shine, called ? 0.8 * m.work : 0);
      tool.glint.scale.setScalar(0.45 + 0.3 * Math.max(shine, called ? m.work : 0));
    });
  }

  /** Just over the called tool, in the world: where a call goes in and its answer comes out. */
  over(): Vector3 {
    const tool = this.tools[0];
    if (!tool) return new Vector3(TOOL_SPOT[0], 0.6, TOOL_SPOT[1]);
    return tool.holder.position.clone().setY(tool.top + 0.12);
  }
}
