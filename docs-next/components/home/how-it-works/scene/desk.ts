/**
 * Which desk object stands for which tool, by the tool's name: weather is a barometer, search a magnifying glass,
 * files a folder, calendar a desk calendar, notes a legal pad. A tool not named here is a small walnut box with its
 * name on a brass plate.
 */
import { BoxGeometry, Group, PlaneGeometry } from 'three';
import { barometer } from './barometer';
import { calendar } from './calendar';
import { brass, walnut } from './finishes';
import { folder } from './folder';
import type { Kit } from './kit';
import { magnifier } from './magnifier';
import { notepad } from './notepad';
import { drawn } from './paper';

/** A tool on the table: its body, whether it lies flat, and how it moves while it works (0 at rest, 1 at work). */
export interface DeskObject {
  readonly body: Group;
  readonly lies: boolean;
  work(much: number, clock: number): void;
}

const OBJECTS: Readonly<Record<string, (kit: Kit) => DeskObject>> = { weather: barometer, search: magnifier, files: folder, calendar, notes: notepad };

function plainBox(kit: Kit, name: string): DeskObject {
  const body = new Group();
  const lid = new Group();
  kit.part(body, new BoxGeometry(0.42, 0.16, 0.3), walnut(kit), [0, 0.08, 0]);
  lid.position.set(0, 0.16, -0.15);
  body.add(lid);
  kit.part(lid, new BoxGeometry(0.43, 0.03, 0.31), walnut(kit, '#6b4631'), [0, 0.015, 0.15]);
  const plate = drawn(256, 64, (pen, w, h) => {
    pen.fillStyle = '#c99b4e';
    pen.fillRect(0, 0, w, h);
    pen.fillStyle = '#2a1d0c';
    pen.font = '600 34px ui-monospace, Menlo, monospace';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(name.slice(0, 12), w / 2, h / 2 + 2);
  });
  kit.part(body, new PlaneGeometry(0.22, 0.055), kit.skin('#ffffff', { map: kit.keep(plate), metalness: 0.6, roughness: 0.35 }), [0, 0.08, 0.151]);
  kit.part(body, new BoxGeometry(0.06, 0.02, 0.02), brass(kit), [0, 0.15, 0.16]);
  return { body, lies: false, work: (much, clock) => (lid.rotation.x = -much * (0.7 + 0.1 * Math.sin(clock * 3))) };
}

export const objectFor = (kit: Kit, name: string): DeskObject => (OBJECTS[name] ?? ((k: Kit) => plainBox(k, name)))(kit);
