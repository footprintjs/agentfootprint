/**
 * Which object stands for which tool, by the tool's name. A new tool object is one file and one line here; a tool the
 * kit has no object for gets a plain engraved box with its name.
 */
import type { Group } from 'three';
import type { Materials } from '../../look/materials';
import { engravedBox } from './box';
import { magnifier } from './magnifier';
import { weatherStation } from './weatherStation';

/**
 * A tool on the table: its body, whether it lies flat, and how it moves while it works: `much` 0 at rest to 1 at work,
 * `worked` how far through its work it is (0 before, 1 after), so a part that turns stops where the work left it.
 */
export interface DeskObject {
  readonly body: Group;
  readonly lies: boolean;
  work(much: number, clock: number, worked: number): void;
}

const OBJECTS: Readonly<Record<string, (kit: Materials) => DeskObject>> = { weather: weatherStation, search: magnifier };

/** The object for a tool: its own when the kit has one, else an engraved box with its name. */
export const objectFor = (kit: Materials, name: string): DeskObject => OBJECTS[name]?.(kit) ?? engravedBox(kit, name);
