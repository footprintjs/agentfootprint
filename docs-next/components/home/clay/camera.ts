/**
 * The camera both internals films use: it looks at a part of the floor, fitted into the room the captions leave free
 * (right of the caption card on a wide screen, under it on a phone), with a slow drift. Each page says what to look at
 * when (its scene/script.ts · lookAt); this only frames it.
 */
import { Vector3, type PerspectiveCamera } from 'three';
import type { ResizeOpts } from '../stand/stage';

/** What to look at: the middle, how much of the floor across, how high, how far back, and how much from above. */
export interface Look {
  readonly x: number;
  readonly wide: number;
  readonly tall: number;
  readonly z: number;
  readonly lift: number;
}

/** Puts the camera where it sees `look`. Hands back how far away it stands, for the fog. */
export function frame(camera: PerspectiveCamera, fov: number, { W, H, o }: { W: number; H: number; o: ResizeOpts }, { x, wide: across, tall, z, lift }: Look, clock: number) {
  const portrait = !!o.portrait;
  const still = !!o.still;
  /* The free room: right of the card on a wide screen, under it on a phone. */
  const left = still || portrait ? 0 : (o.gutter ?? 24) * 1.5 + (o.capW ?? 0);
  const top = still ? 0 : (o.head ?? 0) + (portrait ? (o.capZone ?? 0) + 44 : 0);
  const bottom = still ? H : H - (o.rail ?? 54);
  const [fw, fh] = [Math.max(120, W - left), Math.max(120, bottom - top)];
  let unit = across / fw;
  unit = Math.max(unit, (portrait ? tall + 0.6 : tall) / fh);
  const high = H * unit;
  const far = high / (2 * Math.tan((fov * Math.PI) / 360));
  /* on a phone there is room above: keep what is looked at in the middle of it */
  const middle = portrait ? Math.min(fh * unit * 0.36, tall * 0.6) : fh * unit * 0.36;
  const to = new Vector3(x, middle, z);
  camera.position.set(to.x + Math.sin(clock * 0.35) * far * 0.01 - far * 0.03, to.y + far * lift, z + far);
  camera.lookAt(to);
  camera.setViewOffset(W, H, -(left + fw / 2 - W / 2), -(top + fh / 2 - H / 2), W, H);
  camera.updateMatrixWorld();
  return far;
}
