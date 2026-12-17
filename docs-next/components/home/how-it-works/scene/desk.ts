/**
 * Which desk object stands for which tool, by the tool's name: weather is a barometer, search a magnifying glass.
 */
import { barometer } from './barometer';
import type { Group } from 'three';
import type { Kit } from './kit';
import { magnifier } from './magnifier';

/** A tool on the table: its body, whether it lies flat, and how it moves while it works (0 at rest, 1 at work). */
export interface DeskObject {
  readonly body: Group;
  readonly lies: boolean;
  work(much: number, clock: number): void;
}

const OBJECTS: Readonly<Record<string, (kit: Kit) => DeskObject>> = { weather: barometer, search: magnifier };

/** The object for a tool, or `null` when the film has none for that name. */
export const objectFor = (kit: Kit, name: string): DeskObject | null => OBJECTS[name]?.(kit) ?? null;
