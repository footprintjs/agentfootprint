/**
 * The still's header: a cut line keeps the longest start that fits and ends in an ellipsis; the panel's layout fits
 * the still and grows by one line's height per line.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitText, pictureLayout, pictureRowAt } from './ledgerPicture';

/** Every letter 7 px wide, the ellipsis too. */
const mono = (s: string) => s.length * 7;

test('a line that fits is kept whole', () => {
  assert.equal(fitText('Tool started: weather', 400, mono), 'Tool started: weather');
});

test('a long line keeps the longest start that fits and ends in an ellipsis', () => {
  const cut = fitText('Tool said: checked station SFO, did not check station OAK', 140, mono);
  assert.ok(cut.endsWith('…'), cut);
  assert.ok(mono(cut) <= 140, `${cut} is ${mono(cut)} px`);
  /* 20 characters fill 140 px; the 19th letter is a space, so the cut ends at the word before it */
  assert.equal(cut, 'Tool said: checked…');
  assert.equal(fitText('abcdefghijklmnopqrstuvwxyz', 140, mono), 'abcdefghijklmnopqrs…', 'nineteen letters and the ellipsis');
});

test('no room at all leaves nothing, not a lone broken letter', () => {
  assert.equal(fitText('anything', 3, mono), '');
  assert.equal(fitText('anything', 7, mono), '…');
});

test('the panel fits the still and grows by one line per line', () => {
  for (const [W, portrait] of [[980, false], [390, true]] as const) {
    const one = pictureLayout(W, portrait, 1);
    const four = pictureLayout(W, portrait, 4);
    assert.ok(one.x > 0 && one.x + one.w < W, `${W}: inside the still`);
    assert.equal(four.bottom - one.bottom, 3 * (one.row + one.gap));
    assert.ok(one.bottom > one.y + one.head + one.row, 'the head and a line fit inside');
  }
});

test("a line's place: inside the panel, one line's height and gap below the one above", () => {
  const at = pictureLayout(980, false, 4);
  const [first, last] = [pictureRowAt(at, 0, 0), pictureRowAt(at, 3, 1)];
  assert.ok(first.x > at.x && last.x < at.x + at.w, 'inside the panel, left to right');
  assert.equal(pictureRowAt(at, 1).y - pictureRowAt(at, 0).y, at.row + at.gap);
  assert.ok(last.y < at.bottom, 'the last line ends above the panel bottom');
});

test('a footnote adds its own line under the lines, and only when asked', () => {
  for (const portrait of [false, true]) {
    const bare = pictureLayout(980, portrait, 4);
    const noted = pictureLayout(980, portrait, 4, true);
    assert.equal(bare.note, 0);
    assert.ok(noted.note > 0);
    assert.equal(noted.bottom - bare.bottom, noted.note);
  }
});

test('on a phone a line is tall enough for a quoted line split in two: badge and marks, then the words', () => {
  const phone = pictureLayout(390, true, 4);
  const wide = pictureLayout(980, false, 4);
  assert.equal(phone.split, true);
  assert.equal(wide.split, false);
  /* the badge's line (15) and a line of words at the phone's font, inside the line's box */
  assert.ok(phone.row - 2 >= 16 + phone.font + 2, `a phone line of ${phone.row} holds two`);
});
