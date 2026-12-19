import { describe, expect, it, vi } from 'vitest';
import {
  compareStructuredAnswers as compare,
  decodeStructuredAnswer as decode,
  orderedAnswerTuple as tuple,
} from '../../../src/answer-validation/structured/decode.js';

const allowed = { allowJsonFence: true };
const fence = (json: string) => ['```json', json, '```'].join('\n');

describe('decode a single typed answer', () => {
  it.each([false, 0, null, 'unknown', '0', 'false', 'a:"9e900" ```json'])(
    'preserves type and value for %j',
    (value) => {
      const json = JSON.stringify(value);
      expect(decode(json)).toEqual({ ok: true, value, json, fenced: false });
      expect(decode(fence(json), allowed)).toEqual({ ok: true, value, json, fenced: true });
    },
  );

  it('admits exactly one explicitly enabled, labelled fence', () => {
    const text = ' \t``` JSON\r\n{"z":1.20e1,"a":[false,null]}\r\n``` \r\n';
    expect(decode(text)).toEqual({ ok: false, reason: 'invalid-json' });
    expect(decode(text, { allowJsonFence: false }).ok).toBe(false);
    expect(decode(text, { allowJsonFence: 'yes' as unknown as boolean }).ok).toBe(false);
    const result = decode(text, allowed);
    expect(result).toEqual({
      ok: true,
      value: { z: 12, a: [false, null] },
      json: '{"a":[false,null],"z":12}',
      fenced: true,
    });
    if (result.ok) {
      expect(Object.isFrozen(result.value)).toBe(true);
      expect(Object.isFrozen((result.value as { a: unknown }).a)).toBe(true);
    }
  });

  it.each([
    '',
    'some prose {"a":1}',
    'false true',
    'false\nthanks',
    '\uFEFF{}',
    '```\n{}\n```',
    '```yaml\n{}\n```',
    '```json {} ```',
    fence('{}') + '\nmore',
    'Here:\n' + fence('{}'),
    fence('{}') + '\n' + fence('null'),
    fence(fence('null')),
    fence('{"a":1,}'),
    fence('/* comment */ {}'),
  ])('refuses partial parses and extra wrappers %#', (text) => {
    expect(decode(text, allowed)).toEqual({ ok: false, reason: 'invalid-json' });
  });

  it.each([
    '{"k":1,"k":1}',
    '[{"x":1,"\\u0078":2}]',
    '{"k":{},"k":{}}',
    '{"a":[9007199254740992]}',
    '-9007199254740993',
    '1.00000000000000001',
    '0.0999999999999999999',
    '1e999',
    '1e-999',
    '-0',
    '-0.0',
    '1.' + '0'.repeat(256),
    '['.repeat(101) + '0' + ']'.repeat(101),
  ])('refuses ambiguity and lossy values before comparing %#', (json) => {
    expect(decode(json)).toEqual({ ok: false, reason: 'unsafe-json' });
    expect(decode(fence(json), allowed)).toEqual({ ok: false, reason: 'unsafe-json' });
    expect(compare(json, json)).toBe('unknown');
    expect(compare('0', json)).toBe('unknown');
    expect(compare(json, '0')).toBe('unknown');
  });

  it('counts bytes before removing wrappers or whitespace', () => {
    const limit = 1024 * 1024;
    const exact = ' '.repeat(limit - 1) + '0';
    expect(decode(exact).ok).toBe(true);
    expect(decode(exact + ' ').ok).toBe(false);
    expect(decode(fence(exact), allowed).ok).toBe(false);
    expect(decode(JSON.stringify('é'.repeat(limit / 2))).ok).toBe(false);
  });

  it('does not run conversions on a non-string or a fence policy getter', () => {
    const toString = vi.fn(() => 'null');
    const get = vi.fn(() => true);
    expect(decode({ toString } as unknown as string).ok).toBe(false);
    expect(decode(fence('1'), Object.defineProperty({}, 'allowJsonFence', { get })).ok).toBe(false);
    expect(get).not.toHaveBeenCalled();
    expect(toString).not.toHaveBeenCalled();
  });
});

describe('compare parsed answers', () => {
  it('distinguishes identical text, presentation and unknown input', () => {
    const draft = '{"x":1e-2, "items":[{"b":1,"a":2}]}';
    const final = '{"items":[{"a":2,"b":1}],"x":0.01}';
    expect(compare(draft, draft)).toBe('identical');
    expect(compare(draft, final)).toBe('text-only');
    expect(compare(fence(draft), final, allowed)).toBe('text-only');
    expect(compare(fence(draft), final)).toBe('unknown');
    expect(compare('prose', 'prose')).toBe('unknown');
  });

  it.each([
    ['0', 'false'],
    ['false', '"false"'],
    ['"0"', '0'],
    ['null', '"unknown"'],
    ['{"n":null}', '{}'],
    ['[0,1]', '[1,0]'],
    ['{"x":" A"}', '{"x":"A"}'],
    ['{"x":[1,{"v":2}]}', '{"x":[1,{"v":3}]}'],
    ['{"__proto__":null}', '{}'],
  ])('keeps changes to presence, order, type and value %#', (before, after) => {
    expect(compare(before, after)).toBe('changed');
    expect(compare(after, before)).toBe('changed');
  });
});

describe('replay only a declared exact key set', () => {
  it('uses host order, preserving false, zero and null as present fields', () => {
    const data = { n: null, a: false, z: 0, nested: ['unknown'] };
    const result = tuple(data, ['z', 'a', 'n', 'nested']);
    data.nested[0] = 'different';
    expect(result).toEqual([0, false, null, ['unknown']]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result?.[3])).toBe(true);
  });

  it('reads own keys only, including names that shadow Object methods', () => {
    const result = decode('{"__proto__":null,"toString":false,"1":0}');
    expect(result.ok && tuple(result.value, ['toString', '1', '__proto__'])).toEqual([
      false,
      0,
      null,
    ]);
    expect(tuple({ a: 1 }, ['toString'])).toBeUndefined();
  });

  it.each([
    [{}, []],
    [{}, ['x']],
    [{ x: 1 }, ['x', 'x']],
    [{ x: 1, y: 2 }, ['x']],
    [{ x: 1, y: 2 }, ['x', 'z']],
    [[1], ['0']],
    [null, ['x']],
    [{ x: undefined }, ['x']],
    [{ x: { n: Number.MAX_SAFE_INTEGER + 1 } }, ['x']],
    [{ x: [NaN] }, ['x']],
    [{ x: -0 }, ['x']],
    [{ x: new Date(0) }, ['x']],
    [Object.create({ x: 1 }), ['x']],
    [{ x: 1 }, new Array(1)],
    [Object.defineProperty({ x: 1 }, 'extra', { value: 1 }), ['x']],
    [{ x: 1, [Symbol('extra')]: null }, ['x']],
  ] as [unknown, string[]][])('rejects undeclared or non-JSON data %#', (value, keys) => {
    expect(tuple(value, keys)).toBeUndefined();
  });

  it('never evaluates ordinary accessors on either argument', () => {
    const get = vi.fn(() => 'x');
    const row = Object.defineProperty({}, 'x', { get, enumerable: true });
    const keys = Object.defineProperty(['x'], '0', { get, enumerable: true });
    expect(tuple(row, ['x'])).toBeUndefined();
    expect(tuple({ x: 1 }, keys)).toBeUndefined();
    expect(get).not.toHaveBeenCalled();
  });
});
