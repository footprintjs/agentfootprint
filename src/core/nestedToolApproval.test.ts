import { describe, expect, it } from 'vitest';
import { jsonBytes } from '../lib/boundedJson.js';
import { readNestedToolWait, type NestedToolWait } from './nestedToolApproval.js';

const limit = 2 * 1024 * 1024;
const parcel: NestedToolWait = {
  version: 1,
  occurrence: '1.2.3.4.5',
  implementation: 'chart:finance-v1',
  gate: { id: 'a'.repeat(300), revision: 2 },
  saved: 'held-engine-value',
  resultPolicy: '[]',
  question: { kind: 'nested-tool-approval', requestId: 'request', question: 'Approve?' },
};

describe('nested approval private carrier', () => {
  it('preserves the full gate while the whole serialized wait fits', () => {
    const saved = 'x'.repeat(limit - jsonBytes({ ...parcel, saved: '' }));
    const wait = { ...parcel, saved };
    expect(readNestedToolWait(wait)).toEqual(wait);
    expect(() => readNestedToolWait({ ...wait, saved: saved + 'x' })).toThrow('unavailable');
  });

  it('counts the serialized UTF-8 bytes of all fields, including JSON escaping', () => {
    const saved = '"'.repeat(Math.floor(limit / 2));
    expect(saved.length + parcel.gate.id.length).toBeLessThan(limit);
    expect(() => readNestedToolWait({ ...parcel, saved })).toThrow('unavailable');
    expect(() =>
      readNestedToolWait({ ...parcel, gate: { ...parcel.gate, id: '€'.repeat(limit / 2) } }),
    ).toThrow('unavailable');
  });
});
