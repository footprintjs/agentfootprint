/** The tag's shortening rule: a message is never cut silently; whatever is left out, the shown text ends in "…". */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LINES, PER_LINE, cut, linesOf } from './shorten';

const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Real shapes the film's tags carry: JSON tool answers, a tool call, plain words, one long word. */
const MESSAGES = [
  'Weather in SF?',
  'weather({"city":"SF"})',
  'SF: sunny, 72F',
  '{"city":"SF","tempF":72}',
  '{"af_absent":true,"outcome":"nothing_found","looked_for":"current weather for SF","checked":[{"what":"station SFO"}],"n…',
  'It is sunny and 72F in SF.',
  'weather service down',
  'x'.repeat(200),
  'a b c d e f g h i j k l m n o p q r s t u v w x y z a b c d e f g h i j k l m n o p q r s t u v w x y z',
  JSON.stringify({ items: Array.from({ length: 12 }, (_, i) => ({ id: i, name: `item ${i}` })) }),
];

test('a message that fits is shown whole, with no ellipsis of its own', () => {
  for (const message of MESSAGES.filter((m) => m.length <= PER_LINE)) assert.deepEqual(linesOf(message), [message]);
});

test('every line fits, and there are never more than two', () => {
  for (const message of MESSAGES) {
    const lines = linesOf(message);
    assert.ok(lines.length >= 1 && lines.length <= LINES, message);
    for (const line of lines) assert.ok(line.length <= PER_LINE, `${line} is longer than ${PER_LINE}`);
  }
});

test('never silent: when anything is left out, the last line ends in "…"', () => {
  for (const message of MESSAGES) {
    const lines = linesOf(message);
    const whole = lines.join('').replace(/ /g, '') === message.replace(/\s/g, '');
    if (!whole) assert.ok(lines.at(-1)!.endsWith('…'), `"${message}" was cut to ${JSON.stringify(lines)} without an ellipsis`);
    /* what is shown is the message's own start: nothing is reworded */
    const kept = lines.join('').replace(/…$/, '').replace(/ /g, '');
    assert.ok(flat(message).replace(/ /g, '').startsWith(kept), `${JSON.stringify(lines)} is not the start of "${message}"`);
  }
});

test('a JSON value is never cut short without its "…"', () => {
  for (const message of MESSAGES.filter((m) => m.startsWith('{'))) {
    const lines = linesOf(message);
    if (lines.join('').length < message.length) assert.ok(lines.at(-1)!.endsWith('…'), message);
  }
});

test('cut: short text stays, long text keeps its start and ends in "…"', () => {
  assert.equal(cut('abc', 5), 'abc');
  assert.equal(cut('abcdefgh', 5), 'abcd…');
  assert.equal(cut('abcdefgh', 5).length, 5);
});
