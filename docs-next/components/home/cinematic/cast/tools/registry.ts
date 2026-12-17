/**
 * Which object stands for which tool, by the tool's name. A new tool object is one file and one line here; a tool the
 * kit has no object for gets a plain engraved box with its name.
 */
import type { Group } from 'three';
import type { Materials } from '../../look/materials';
import { barometer } from './barometer';
import { engravedBox } from './box';
import { magnifier } from './magnifier';

/** A tool on the table: its body, whether it lies flat, and how it moves while it works (0 at rest, 1 at work). */
export interface DeskObject {
  readonly body: Group;
  readonly lies: boolean;
  work(much: number, clock: number): void;
}

const OBJECTS: Readonly<Record<string, (kit: Materials) => DeskObject>> = { weather: barometer, search: magnifier };

/** The object for a tool: its own when the kit has one, else an engraved box with its name. */
export const objectFor = (kit: Materials, name: string): DeskObject => OBJECTS[name]?.(kit) ?? engravedBox(kit, name);
