/**
 * The tools on the table: every tool the run registered that the film has an object for, each at its own seat on the
 * stage, because every registered tool is offered to the model on each call. They jump in with the cast and settle;
 * the tool whose turn it is works where it stands when the postman brings it the call. A tool nobody calls never moves.
 */
import { Box3, Group, Vector3, type Sprite } from 'three';
import { namePlate } from './bubbles';
import type { Card } from './card';
import { objectFor, type DeskObject } from './desk';
import type { Kit } from './kit';
import { ease, lerp } from './math';
import { MARK, VOICE } from './palette';
import { POOL, TOOL_SEATS, TOOL_SIZE, type Seat } from './set';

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
  /** How far each tool has come on its jump onto the stage (0 not yet, 1 settled), by its place in the rack. */
  readonly jump: (i: number) => number;
  /** How much each tool shines while it is offered to the model (0 none, 1 full). */
  readonly offered: number;
  /** How hard the called tool is at work, and whether its call failed: its glint turns red. */
  readonly work: number;
  readonly failed: boolean;
}

export class ToolRack extends Group {
  /** The name plate under each tool, and where it stands. */
  readonly plates: { readonly card: Card; readonly at: () => Vector3 }[] = [];
  private readonly tools: Tool[];

  /** `names`: every registered tool; `called`: the one the model calls. */
  constructor(
    kit: Kit,
    names: readonly string[],
    private readonly called: string,
  ) {
    super();
    this.tools = names.flatMap((name) => {
      const desk = objectFor(kit, name);
      const seat = TOOL_SEATS[name];
      if (!desk || !seat) return [];
      const holder = new Group();
      holder.add(desk.body);
      holder.scale.setScalar(TOOL_SIZE);
      this.add(holder);
      const top = new Box3().setFromObject(desk.body).max.y * TOOL_SIZE;
      const glint = kit.glow('#fff1c8', 0.55, 0);
      glint.position.y = top / TOOL_SIZE * 0.6 + 0.05;
      holder.add(glint);
      this.plates.push({ card: namePlate(name, VOICE.tool), at: () => holder.position.clone().add(new Vector3(0, 0.02, desk.lies ? 0.36 : 0.26)) });
      return [{ name, desk, seat, holder, glint, top }];
    });
  }

  draw(m: ToolMoment) {
    this.tools.forEach((tool, i) => {
      const called = tool.name === this.called;
      const [x, z, turn] = tool.seat;
      /* out of the middle of the ring, over in an arc, a small bounce as it lands */
      const k = m.jump(i);
      const fly = ease.out(Math.min(1, k / 0.8));
      tool.holder.visible = k > 0.001;
      tool.holder.position.set(lerp(POOL.x, x, fly), 0.9 * Math.sin(Math.PI * Math.min(1, k / 0.8)) + 0.05 * Math.sin(Math.PI * Math.max(0, (k - 0.8) / 0.2)), lerp(POOL.z, z, fly));
      tool.holder.rotation.y = turn + (1 - fly) * 2.2;
      const squash = Math.sin(Math.PI * Math.max(0, (k - 0.75) / 0.25)) * 0.12;
      tool.holder.scale.set(TOOL_SIZE * (1 + squash * 0.5), TOOL_SIZE * (1 - squash), TOOL_SIZE * (1 + squash * 0.5));
      tool.desk.work(called ? m.work : 0, m.clock);
      const shine = m.offered * (0.75 + 0.25 * Math.sin(m.clock * 3 + i * 1.3));
      tool.glint.material.color.set(called && m.failed && m.work > 0.01 ? MARK.fail : '#fff1c8');
      tool.glint.material.opacity = Math.max(0.5 * shine, called ? 0.8 * m.work : 0);
      tool.glint.scale.setScalar(0.45 + 0.3 * Math.max(shine, called ? m.work : 0));
    });
  }

  /** How many tools stand on the stage. */
  get count() {
    return this.tools.length;
  }

  /** Just over the called tool, in the world: where a call goes in and its answer comes out. */
  over(): Vector3 {
    const tool = this.tools.find((t) => t.name === this.called);
    if (!tool) return new Vector3(POOL.x, 0.6, POOL.z);
    return tool.holder.position.clone().setY(tool.top + 0.1);
  }
}
