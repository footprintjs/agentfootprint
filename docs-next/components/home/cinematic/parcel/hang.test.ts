/** Where a tag hangs: never over what the shot is about when any side is clear, and the clear side it prefers. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hangAt, hangOf, type Hang, type KeepOut } from './hang';

const covers = (hang: Hang, w: number, h: number, disc: KeepOut) => {
  const [cx, cy] = hangAt(hang, w, h);
  const dx = Math.max(0, Math.abs(disc.x - cx) - w / 2);
  const dy = Math.max(0, Math.abs(disc.y - cy) - h / 2);
  return Math.hypot(dx, dy) < disc.r;
};

test('nothing to avoid: the first side it prefers', () => {
  assert.equal(hangOf(1, 0.5, []), 'right');
  assert.equal(hangOf(1, 0.5, [], ['left', 'right']), 'left');
});

test('the model on the right: the tag goes left', () => {
  assert.equal(hangOf(1.2, 0.6, [{ x: 0.6, y: 0, r: 0.3 }]), 'left');
});

test('things on both sides: over or under, whichever is clear', () => {
  const both = [
    { x: 0.75, y: -0.05, r: 0.14 },
    { x: -0.75, y: -0.05, r: 0.14 },
  ];
  assert.equal(hangOf(1.2, 0.6, both), 'over');
  assert.equal(hangOf(1.2, 0.6, [...both, { x: 0, y: 0.5, r: 0.2 }]), 'under');
});

test('a clear side is always taken when there is one: a sweep of places and sizes', () => {
  const sides: Hang[] = ['right', 'left', 'over', 'under'];
  for (let i = 0; i < 400; i++) {
    const a = (i * 2.39996) % (Math.PI * 2);
    const disc = { x: Math.cos(a) * (0.2 + (i % 7) * 0.15), y: Math.sin(a) * (0.2 + (i % 5) * 0.15), r: 0.1 + (i % 3) * 0.1 };
    const [w, h] = [0.5 + (i % 4) * 0.3, 0.2 + (i % 3) * 0.2];
    const chosen = hangOf(w, h, [disc]);
    if (sides.some((side) => !covers(side, w, h, disc))) assert.ok(!covers(chosen, w, h, disc), `${i}: ${chosen} covers the disc though a side was clear`);
  }
});

test('nothing clear: the side that covers least', () => {
  /* a big disc right over the parcel, a little to the left: the right side covers least */
  assert.equal(hangOf(0.6, 0.3, [{ x: -0.3, y: 0, r: 1.5 }]), 'right');
});

test('a weighted disc (a face) is covered last: a side over a prop wins over a side over the face', () => {
  const face = { x: 0, y: 0.4, r: 0.13, weight: 8 };
  const prop = (x: number) => ({ x, y: -0.2, r: 0.35 });
  /* right and left both touch a prop; over touches the face only a little, but the face weighs more */
  const side = hangOf(0.6, 0.5, [face, prop(0.5), prop(-0.5)], ['right', 'left', 'over']);
  assert.notEqual(side, 'over');
  /* without the weight, the shallow face overlap is the least */
  assert.equal(hangOf(0.6, 0.5, [{ ...face, weight: 1 }, prop(0.5), prop(-0.5)], ['right', 'left', 'over']), 'over');
});

test('a parcel in his hand: the tag hangs clear of his body, not under the hand over his legs', () => {
  /* he holds the parcel at his side: his chest just left of it, his legs below; the old phone rule hung it under */
  const chest = { x: -0.22, y: 0.05, r: 0.2, weight: 3 };
  const legs = { x: -0.18, y: -0.35, r: 0.16, weight: 3 };
  const [w, h] = [0.7, 0.3];
  const side = hangOf(w, h, [chest, legs], ['left', 'right', 'over', 'under']);
  assert.equal(side, 'right', 'the side away from him');
  assert.ok(covers('under', w, h, legs), 'under would have covered his legs');
});
