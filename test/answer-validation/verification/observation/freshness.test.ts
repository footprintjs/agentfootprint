import { describe, expect, it } from 'vitest';
import { run, asOfMs, now, temperature, sample, primary } from './run.js';

const fresh = { ...temperature, freshness: { asOfMs, maxAgeMs: 300_000 } };
const answer = { tempF: 72 };
const aged = (measuredAtMs?: unknown) => {
  const tempF = {
    subject: 'S1',
    unit: 'F',
    scope: 'noon',
    value: 72,
    ...(measuredAtMs !== undefined && { measuredAtMs: measuredAtMs as number }),
  };
  return { ...primary, values: { tempF } };
};

describe('a host clock and a separate time comparison', () => {
  it.each([
    [asOfMs - 300_000, 'within-age', true, 'supported'],
    [asOfMs - 301_000, 'stale-reading', false, 'contradiction'],
    [asOfMs - 7_200_000, 'stale-reading', false, 'contradiction'],
    [undefined, 'undated', false, 'unknown'],
    ['yesterday', 'invalid-time', false, 'unknown'],
    [asOfMs + 1, 'future-reading', false, 'contradiction'],
  ] as const)(
    'decides %s at the measurement timestamp',
    async (measurement, reason, allowed, time) => {
      const { report, delivered, saved, read } = await run({
        fields: [fresh],
        receipts: [aged(measurement)],
        answer,
      });
      expect(delivered).toBe(allowed);
      expect(report.checks).toContainEqual(
        expect.objectContaining({ id: 'age.tempF:freshness@1', path: '/tempF', reason }),
      );
      expect(report.requestedFacts?.items[0]).toMatchObject({
        time,
        status: allowed ? 'supported' : 'unverified',
      });
      expect(saved.snapshot.sharedState.findingsLedger).toContainEqual(
        expect.objectContaining({ kind: 'clock', now, nowSource: 'app' }),
      );
      expect(read).toHaveBeenCalledTimes(1);
    },
  );
  it('never accepts a matching interval alone', async () => {
    const row = { subject: 'S1', unit: 'F', scope: 'noon', measuredAtMs: asOfMs };
    const { report, delivered } = await run({
      fields: [fresh],
      receipts: [{ ...primary, values: { tempF: row } }],
      answer,
    });
    expect(delivered).toBe(false);
    expect(report.requestedFacts?.items[0]).toMatchObject({
      time: 'supported',
      status: 'unverified',
    });
  });
  it('never confuses a forecast interval with a fresh current reading', async () => {
    const { delivered } = await run({
      fields: [{ ...fresh, scope: 'tomorrow' }],
      receipts: [primary],
      answer,
    });
    expect(delivered).toBe(false);
  });
  it('does not impose a global age policy', async () => {
    const { report, delivered } = await run({
      fields: [temperature],
      receipts: [aged(sample.measuredAtMs - 7_200_000)],
      answer,
    });
    expect(delivered).toBe(true);
    expect(report.requestedFacts?.items[0].time).toBeUndefined();
  });
});
