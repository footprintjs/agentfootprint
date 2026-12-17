/**
 * The tools on the table: every tool the run registered that has a seat on the stage (every registered tool is offered
 * to the model on each call), each as its object from the registry. They jump in with the cast and settle;
 * the tool whose turn it is works where it stands when the postman brings it the call. A tool nobody calls never moves.
 */
import { Box3, Group, Vector3, type Sprite } from 'three';
import type { Card } from '../../look/card';
import type { Materials } from '../../look/materials';
import { MARK } from '../../look/palette';
import { jump } from '../../motion/jump';
import type { Seat, Spot } from '../../set/place';
import { namePlate } from '../bubbles';
import { objectFor, type DeskObject } from './registry';

/**
 * Where the tools stand: a seat for each by name, how big they stand (`sizes` for one that differs), where they jump in
 * from, their plates' tone.
 */
export interface RackLayout {
  readonly seats: Readonly<Record<string, Seat>>;
  readonly size: number;
  readonly sizes?: Readonly<Record<string, number>>;
  readonly from: Spot;
  readonly tone: string;
}

interface Tool {
  readonly name: string;
  readonly desk: DeskObject;
  readonly seat: Seat;
  readonly holder: Group;
  readonly glint: Sprite;
  readonly size: number;
  /** How high its top stands. */
  readonly top: number;
}

export interface ToolMoment {
  readonly clock: number;
  /** How far each tool has come on its jump onto the stage (0 not yet, 1 settled), by its place in the rack. */
  readonly jump: (i: number) => number;
  /** How much each tool shines while it is offered to the model (0 none, 1 full). */
  readonly offered: number;
  /** How hard the called tool is at work, how far through its work it is, and whether its call failed (its glint turns red). */
  readonly work: number;
  readonly worked: number;
  readonly failed: boolean;
}

export class ToolRack extends Group {
  /** The name plate under each tool, and where it stands. */
  readonly plates: { readonly card: Card; readonly at: () => Vector3 }[] = [];
  private readonly tools: Tool[];

  /** `names`: every registered tool; `called`: the one the model calls. */
  constructor(
    kit: Materials,
    names: readonly string[],
    private readonly called: string,
    private readonly layout: RackLayout,
  ) {
    super();
    this.tools = names.flatMap((name) => {
      const seat = layout.seats[name];
      if (!seat) return [];
      const desk = objectFor(kit, name);
      const size = layout.sizes?.[name] ?? layout.size;
      const holder = new Group();
      holder.add(desk.body);
      holder.scale.setScalar(size);
      this.add(holder);
      const top = new Box3().setFromObject(desk.body).max.y * size;
      const glint = kit.glow('#fff1c8', 0.55, 0);
      glint.position.y = (top / size) * 0.6 + 0.05;
      holder.add(glint);
      this.plates.push({ card: namePlate(name, layout.tone), at: () => holder.position.clone().add(new Vector3(0, 0.02, desk.lies ? 0.36 : 0.26)) });
      return [{ name, desk, seat, holder, glint, size, top }];
    });
  }

  draw(m: ToolMoment) {
    this.tools.forEach((tool, i) => {
      const called = tool.name === this.called;
      const [x, z, turn] = tool.seat;
      /* out of the middle of the ring, over in an arc, a small bounce as it lands */
      const k = m.jump(i);
      const hop = jump(k, this.layout.from, x, z, 0.9, 0.05);
      const fly = hop.fly;
      tool.holder.visible = k > 0.001;
      tool.holder.position.set(hop.x, hop.y, hop.z);
      tool.holder.rotation.y = turn + (1 - fly) * 2.2;
      const [s, squash] = [tool.size, hop.squash];
      tool.holder.scale.set(s * (1 + squash * 0.5), s * (1 - squash), s * (1 + squash * 0.5));
      tool.desk.work(called ? m.work : 0, m.clock, called ? m.worked : 0);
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

  /** Each tool on the stage as a ball in the room (where its middle is, how big): what a tag must not cover. */
  bodies(): { readonly at: Vector3; readonly r: number }[] {
    return this.tools
      .filter((t) => t.holder.visible)
      .map((t) => {
        const box = new Box3().setFromObject(t.desk.body);
        const size = box.getSize(new Vector3());
        return { at: box.getCenter(new Vector3()), r: Math.max(0.18, 0.5 * Math.max(size.x, size.y, size.z)) };
      });
  }

  /** Just over the called tool, in the world: where a call goes in and its answer comes out. */
  over(): Vector3 {
    const tool = this.tools.find((t) => t.name === this.called);
    if (!tool) return new Vector3(this.layout.from[0], 0.6, this.layout.from[1]);
    return tool.holder.position.clone().setY(tool.top + 0.1);
  }
}
