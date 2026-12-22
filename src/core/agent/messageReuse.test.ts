import { describe, expect, it } from 'vitest';
import type { LLMMessage } from '../../provider-contract/types.js';
import { createMessageReuse } from './messageReuse.js';

const user = (content: string): LLMMessage => ({ role: 'user', content });
const call = (id: string, k: number): LLMMessage => ({
  role: 'assistant',
  content: '',
  toolCalls: [{ id, name: 'rows', args: { k, nested: [{ k }] } }],
});
const result = (toolCallId: string, content: string): LLMMessage => ({
  role: 'tool',
  content,
  toolCallId,
});
const copy = <T>(value: T): T => structuredClone(value);

describe('createMessageReuse', () => {
  it('gives an unchanged message the object the previous request used', () => {
    const { reuse } = createMessageReuse();
    const first = reuse([user('go'), call('c1', 1)]);
    const second = reuse([...copy(first), result('c1', 'rows')]);
    expect(second[0]).toBe(first[0]);
    expect(second[1]).toBe(first[1]);
    const third = reuse(copy(second));
    expect(third.map((message, i) => message === second[i])).toEqual([true, true, true]);
  });

  it('keeps the new object when anything in the message differs', () => {
    const before = [call('c1', 1), result('c1', 'rows')];
    const changed: LLMMessage[] = [
      {
        ...copy(before[0]!),
        toolCalls: [{ id: 'c1', name: 'rows', args: { k: 1, nested: [{ k: 2 }] } }],
      },
      { ...copy(before[1]!), outcome: 'failed' },
    ];
    const { reuse } = createMessageReuse();
    reuse(before);
    const after = reuse(changed);
    expect(after[0]).toBe(changed[0]);
    expect(after[1]).toBe(changed[1]);
  });

  it('finds the messages that stayed after a window dropped the oldest turns', () => {
    const { reuse } = createMessageReuse();
    const first = reuse([
      user('go'),
      call('c1', 1),
      result('c1', 'a'),
      call('c2', 2),
      result('c2', 'b'),
    ]);
    const second = reuse(copy([first[0]!, first[3]!, first[4]!, call('c3', 3)]));
    expect(second.slice(0, 3)).toEqual([first[0], first[3], first[4]]);
    expect([second[0] === first[0], second[1] === first[3], second[2] === first[4]]).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('finds them after one summary took the place of several turns', () => {
    const { reuse } = createMessageReuse();
    const first = reuse([user('go'), call('c1', 1), result('c1', 'a'), user('and now?')]);
    const second = reuse([user('summary of c1'), copy(first[3]!)]);
    expect(second[0]).toEqual(user('summary of c1'));
    expect(second[1]).toBe(first[3]);
  });

  it('gives each earlier object out once, so two equal messages stay two objects', () => {
    const { reuse } = createMessageReuse();
    const first = reuse([user('ok')]);
    const second = reuse([user('ok'), user('ok')]);
    expect(second[0]).toBe(first[0]);
    expect(second[1]).not.toBe(second[0]);
  });

  it('gives up on a history in which every message was rewritten, and says the same', () => {
    // All of them are assistant messages with no text, so only the full comparison tells them apart.
    const size = 200;
    let looks = 0;
    const counted = (message: LLMMessage): LLMMessage =>
      Object.defineProperty(message, 'role', {
        enumerable: true,
        configurable: true,
        get: () => {
          looks += 1;
          return 'assistant';
        },
      });
    const { reuse } = createMessageReuse();
    reuse(Array.from({ length: size }, (_, k) => call(`old${k}`, k)));
    const rewritten = Array.from({ length: size }, (_, k) => counted(call(`new${k}`, k)));
    const out = reuse(rewritten);
    expect(out.every((message, i) => message === rewritten[i])).toBe(true);
    expect(looks).toBeLessThan(size * 20); // each with each would be 40,000 and more
    // The next call finds them all again.
    const next = reuse(
      rewritten.map((message, k) => ({ ...call(`new${k}`, k), role: message.role })),
    );
    expect(next.every((message, i) => message === rewritten[i])).toBe(true);
  });

  it('holds only the newest request', () => {
    const { reuse } = createMessageReuse();
    const first = reuse([user('go')]);
    reuse([]);
    expect(reuse([user('go')])[0]).not.toBe(first[0]);
  });

  it('never changes what the request says: any histories, in any order', () => {
    let seed = 7;
    const roll = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    const { reuse } = createMessageReuse();
    let reusedCount = 0;
    let previous: readonly LLMMessage[] = [];
    for (let round = 0; round < 500; round++) {
      const read = Array.from({ length: roll(12) }, () => {
        const kind = roll(3);
        const k = roll(4);
        return kind === 0
          ? user(`u${k}`)
          : kind === 1
          ? call(`c${k}`, k)
          : result(`c${k}`, `r${k}`);
      });
      const asRead = copy(read);
      const out = reuse(read);
      expect(out).toEqual(asRead);
      expect(new Set(out).size).toBe(out.length);
      reusedCount += out.filter((message) => previous.includes(message)).length;
      previous = out;
    }
    expect(reusedCount).toBeGreaterThan(0);
  });
});
