/**
 * The camera fit: whatever the screen, every point a shot is given lands inside the room the captions, the header and
 * the rail leave free. The views are the ones the site's film shell makes (stand/live.ts · measure) at the four sizes
 * the site is checked at.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { corners, fit, freeRoom, type Angle, type View } from './fit';

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** The options the film shell hands the film at `W` × `H` (stand/live.ts · measure; the stage fills the screen). */
function shellView(W: number, H: number): View {
  const portrait = W < 860 || W / H < 1.1;
  return {
    W,
    H,
    o: { head: portrait ? 30 : 46, capZone: portrait ? clamp(H * 0.3, 172, 262) : 0, gutter: clamp(W * 0.035, 14, 56), capW: portrait ? 0 : clamp(W * 0.3, 290, 440), rail: 54, portrait },
  };
}

const SIZES = [
  [1510, 830],
  [1280, 720],
  [1920, 1080],
  [390, 844],
] as const;

/** A wide shot and a close one, each with points off the box (a card, a character beside the shot). */
const SHOTS: readonly { readonly box: Box3; readonly extra: readonly Vector3[]; readonly angle: Angle }[] = [
  { box: new Box3(new Vector3(-4.3, 0, -1.4), new Vector3(4.8, 1.6, 1.35)), extra: [new Vector3(5.6, 2.2, -0.4)], angle: { yaw: 0.04, pitch: 0.3 } },
  { box: new Box3(new Vector3(0.1, 0, -0.3), new Vector3(1.8, 1.45, 0.8)), extra: [new Vector3(-0.2, 1.9, 0.1), new Vector3(2.3, 0.4, 0.6)], angle: { yaw: -0.3, pitch: 0.22 } },
  { box: new Box3(new Vector3(2.2, 0, -1.3), new Vector3(5.1, 2.4, 0.3)), extra: [], angle: { yaw: -0.26, pitch: 0.15 } },
];

test('every given point lands inside the free frame, at every size', () => {
  for (const [W, H] of SIZES) {
    const view = shellView(W, H);
    const room = freeRoom(view);
    for (const { box, extra, angle } of SHOTS) {
      const camera = new PerspectiveCamera(30, W / H, 0.1, 80);
      const points = [...corners(box), ...extra];
      fit(camera, view, angle, box, points, 0.9, 0);
      for (const point of points) {
        const ndc = point.clone().project(camera);
        const [x, y] = [((ndc.x + 1) / 2) * W, ((1 - ndc.y) / 2) * H];
        const at = `${W}×${H} point ${point.toArray().join(',')} at ${x.toFixed(1)}, ${y.toFixed(1)}`;
        assert.ok(ndc.z < 1 && ndc.z > -1, `${at} is behind or past the camera`);
        assert.ok(x >= room.left - 0.5 && x <= room.left + room.w + 0.5, `${at} is outside ${room.left}..${room.left + room.w}`);
        assert.ok(y >= room.top - 0.5 && y <= room.top + room.h + 0.5, `${at} is outside ${room.top}..${room.top + room.h}`);
      }
    }
  }
});

test('the fit is tight: the camera stands no further back than it must', () => {
  const view = shellView(1510, 830);
  const room = freeRoom(view);
  const { box, angle } = SHOTS[1]!;
  const camera = new PerspectiveCamera(30, view.W / view.H, 0.1, 80);
  const points = corners(box);
  fit(camera, view, angle, box, points, 0.9, 0);
  const xs = points.map((p) => ((p.clone().project(camera).x + 1) / 2) * view.W);
  const ys = points.map((p) => ((1 - p.clone().project(camera).y) / 2) * view.H);
  /* one axis is filled to its margin: the shot is as big as the free room allows */
  const spanX = (Math.max(...xs) - Math.min(...xs)) / room.w;
  const spanY = (Math.max(...ys) - Math.min(...ys)) / room.h;
  assert.ok(Math.max(spanX, spanY) > 0.85, `the shot fills ${spanX.toFixed(2)} × ${spanY.toFixed(2)} of the free room`);
});

test('a header over the canvas pushes the free room down, and every point stays under it', () => {
  for (const [W, H] of SIZES) {
    const base = shellView(W, H);
    const clear = freeRoom(base).top + 140;
    const view = { ...base, clear };
    const room = freeRoom(view);
    assert.equal(room.top, clear, `${W}×${H}: the free room starts under the header`);
    const { box, extra, angle } = SHOTS[0]!;
    const camera = new PerspectiveCamera(30, W / H, 0.1, 80);
    const points = [...corners(box), ...extra];
    fit(camera, view, angle, box, points, 0.9, 0);
    for (const point of points) {
      const ndc = point.clone().project(camera);
      const y = ((1 - ndc.y) / 2) * H;
      assert.ok(y >= clear - 0.5, `${W}×${H}: a point at ${y.toFixed(1)} sits under the header (to ${clear})`);
    }
  }
});

test('a still keeps the whole frame but the header it paints at its top', () => {
  for (const portrait of [false, true]) {
    const [W, H] = portrait ? [390, 515] : [980, 706];
    const bare = freeRoom({ W, H, o: { still: true, portrait } });
    assert.deepEqual([bare.left, bare.top, bare.h], [0, 0, H], 'no header: the whole frame');
    const room = freeRoom({ W, H, o: { still: true, portrait }, clear: 120 });
    assert.equal(room.top, 120, 'the free room starts under the painted header');
    assert.equal(room.h, H - 120);
  }
});
