import { expect, it } from 'vitest';
import { stableJson } from '../../src/lib/stableJson.js';

it('spells one object alike in any key order', () => {
  const one = { region: 'east', unit: { floor: 2, room: 7 } };
  const two = { unit: { room: 7, floor: 2 }, region: 'east' };
  expect(stableJson(one)).toBe(stableJson(two));
});

// JSON from a model may carry any key. Two different requests must never share a fingerprint.
it.each(['__proto__', 'constructor', 'toString', ''])('keeps a key named %j', (key) => {
  const more = JSON.parse(`{"status":"open",${JSON.stringify(key)}:{"city":"Boston"}}`);
  expect(JSON.parse(stableJson(more) as string)).toEqual(more);
  expect(stableJson(more)).not.toBe(stableJson({ status: 'open' }));
});
