import { describe, expect, it } from 'vitest';
import { LIMITS, projectSnapshot } from './snapshot.js';
const context = { runId: 'r', turn: 1, identity: { conversationId: 'a' }, startedAt: 5 };
const base = { ref: 'snapshot', generation: '2', asOf: 5, status: 'complete' as const };
describe('turn-start directory bounds', () => {
  it('distinguishes a complete empty directory from unknown, partial, oversized, or late rows', () => {
    expect(projectSnapshot(context, { ...base, rows: [] })?.status).toBe('complete');
    expect(projectSnapshot(context, { ...base, status: 'partial', rows: [] })?.status).toBe(
      'partial',
    );
    expect(projectSnapshot(context, { ...base, asOf: 6, rows: [] })).toBeUndefined();
    const row = { kind: 'report', ref: 'r', label: '🐈'.repeat(250) };
    const output = projectSnapshot(context, { ...base, rows: Array(32).fill(row) })!;
    expect(output.status).toBe('partial');
    expect(output.rows.length).toBeGreaterThan(0);
    expect(Buffer.byteLength(output.text)).toBeLessThanOrEqual(LIMITS.bytes);
    expect(JSON.parse(output.text.split('\n')[1]).rows).toEqual(output.rows);
  });
  it('leaves every suffix row uninspected once the slot limit is exhausted', () => {
    const rows = Array.from({ length: 33 }, (_, i) => ({ kind: 'report', ref: String(i) }));
    Object.defineProperty(rows, '32', {
      get() {
        throw new Error('suffix read');
      },
    });
    const v = projectSnapshot(context, { ...base, rows })!;
    expect(v.status).toBe('partial');
    expect(v.rows).toHaveLength(32);
    expect(v.rows.at(-1)?.ref).toBe('31');
  });
});
