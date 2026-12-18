/**
 * The camera: it looks at what a shot holds from the shot's angle, and stands exactly as far back as it must for every
 * point of it to fit the room the captions leave free (right of the caption on a wide screen, under it on a phone).
 * Nothing a shot holds can leave the screen, whatever the screen's shape.
 */
import { Box3, Vector3, type PerspectiveCamera } from 'three';
import type { ResizeOpts } from '../../stand/stage';

export interface View {
  readonly W: number;
  readonly H: number;
  readonly o: ResizeOpts;
  /** Pixels from the top that a page part over the canvas covers (a record's header): the free room starts below them. */
  readonly clear?: number;
}

/** Which way the camera looks: `yaw` round the table, `pitch` down onto it. */
export interface Angle {
  readonly yaw: number;
  readonly pitch: number;
}

/** The free room on the screen, in pixels: what the captions, the header and the rail leave. */
export function freeRoom({ W, H, o, clear = 0 }: View) {
  const still = !!o.still;
  const portrait = !!o.portrait;
  const left = still || portrait ? 0 : (o.gutter ?? 24) * 1.5 + (o.capW ?? 0);
  /* a still has no captions or rail over it, only the header it paints at its top */
  const top = still ? clear : Math.max((o.head ?? 0) + (portrait ? (o.capZone ?? 0) + 44 : 0), clear);
  const bottom = still ? H : H - (o.rail ?? 54) - 6;
  return { left, top, w: Math.max(120, W - left - (still ? 0 : 8)), h: Math.max(120, bottom - top) };
}

/** The camera's own axes for an angle: where it looks, its right, its up. */
export function axesOf({ yaw, pitch }: Angle) {
  const back = new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  const ahead = back.clone().negate();
  const right = new Vector3().crossVectors(ahead, new Vector3(0, 1, 0)).normalize();
  const up = new Vector3().crossVectors(right, ahead);
  return { back, ahead, right, up };
}

/**
 * Puts the camera, looking along the angle, as close as it can stand with every point in `points` inside the free room
 * (`margin` to spare): for one axis, two points `i`, `j` both fit when `r_i - r_j <= k (h_i + h_j + 2d)` (`r` across,
 * `h` ahead, `d` the distance), so the nearest distance is read off the worst pair, and the camera then slides across
 * to the middle of where it may stand. Exact in perspective: a near point and a far one are weighed as the lens sees
 * them. Hands back how far away it stands.
 */
export function fit(camera: PerspectiveCamera, view: View, angle: Angle, box: Box3, points: readonly Vector3[], margin: number, drift: number): number {
  const room = freeRoom(view);
  const tan = Math.tan((camera.fov * Math.PI) / 360);
  const { back, ahead, right, up } = axesOf(angle);
  const middle = box.getCenter(new Vector3());
  const q = new Vector3();
  const seen = points.map((point) => {
    q.subVectors(point, middle);
    return [q.dot(right), q.dot(up), q.dot(ahead)] as const;
  });
  const axes = [
    { k: (tan * room.w * margin) / view.H, of: 0 },
    { k: (tan * room.h * margin) / view.H, of: 1 },
  ];
  let far = 0.5;
  for (const { k, of } of axes)
    for (const i of seen) for (const j of seen) far = Math.max(far, ((i[of]! - j[of]!) / k - i[2] - j[2]) / 2);
  const [across, lift] = axes.map(({ k, of }) => {
    let [low, high] = [-Infinity, Infinity];
    for (const s of seen) {
      low = Math.max(low, s[of]! - k * (s[2] + far));
      high = Math.min(high, s[of]! + k * (s[2] + far));
    }
    return seen.length ? (low + high) / 2 : 0;
  }) as [number, number];
  camera.position.copy(middle).addScaledVector(back, far).addScaledVector(right, across + drift * far).addScaledVector(up, lift);
  camera.up.set(0, 1, 0);
  camera.lookAt(camera.position.clone().add(ahead));
  const { W, H } = view;
  camera.setViewOffset(W, H, -(room.left + room.w / 2 - W / 2), -(room.top + room.h / 2 - H / 2), W, H);
  camera.updateMatrixWorld();
  return far;
}

/** A box's eight corners. */
export function corners(box: Box3): Vector3[] {
  const { min, max } = box;
  const out: Vector3[] = [];
  for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) out.push(new Vector3(x, y, z));
  return out;
}
