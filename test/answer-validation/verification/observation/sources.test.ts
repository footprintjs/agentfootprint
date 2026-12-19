import { describe, it, expect } from 'vitest';
import { describedResult, type ObservationReceipt } from '../../../../src/index.js';
import { run, now, sample, temperature, primary } from './run.js';

const answer = { tempF: 72 };
const backup = {
  ...primary,
  tool: 'backup',
  occurrence: 'two',
  values: { tempF: { ...sample, value: 77 } },
};
const sources = (policy: 'primary' | 'agreement') => [
  { ...temperature, compare: { tool: 'backup', policy } },
];
const typed = (receipt: ObservationReceipt) =>
  describedResult({
    facts: [{ entity: 'S1', tempF: receipt.values.tempF.value }],
    provenance: { source: receipt.tool, measuredAt: now },
  });

describe('two sources that describe one observation', () => {
  for (const receipts of [
    [primary, backup],
    [backup, primary],
  ]) {
    describe('first call ' + receipts[0].tool, () => {
      it('requires agreement of plain readings, with a safe disagreement notice', async () => {
        const { report, delivered, reopened } = await run({
          fields: sources('agreement'),
          receipts,
          answer,
        });
        expect(delivered).toBe(false);
        expect(reopened.standing).toBe('not-sure');
        const check = report.checks.find((c) => c.id === 'tempF:observation@1');
        const visible =
          check?.reason === 'sources-disagree' && check.disposition === 'checked-fail'
            ? 'The two station readings disagree.'
            : 'Temperature unknown.';
        expect(visible).toBe('The two station readings disagree.');
      });
      it('allows a primary-qualified value and discloses disagreement', async () => {
        const { report, delivered } = await run({ fields: sources('primary'), receipts, answer });
        const check = report.checks.find((c) => c.id === 'tempF:observation@1');
        const visible =
          delivered && check?.disposition === 'checked-pass' && check.reason === 'primary-disputed'
            ? 'Primary reported ' + answer.tempF + ' °F. The backup disagrees.'
            : 'Temperature unknown.';
        expect(visible).toBe('Primary reported 72 °F. The backup disagrees.');
      });
      it('retains the enforcing typed-claims veto on conflicting readings', async () => {
        const { report, delivered } = await run({
          fields: sources('agreement'),
          receipts,
          answer,
          typed,
        });
        expect(delivered).toBe(false);
        expect(report.checks).toContainEqual(
          expect.objectContaining({ id: 'agent:claims:tempF', disposition: 'checked-fail' }),
        );
      });
      it('accepts agreeing comparable readings', async () => {
        const same = receipts.map((r) => ({ ...r, values: primary.values }));
        const { report, delivered, reopened } = await run({
          fields: sources('agreement'),
          receipts: same,
          answer,
          typed,
        });
        expect(delivered).toBe(true);
        expect(report.checks).toContainEqual(expect.objectContaining({ reason: 'sources-agree' }));
        expect(reopened.standing).toBe('known');
      });
    });
  }
  it.each([
    { subject: 'S2' },
    { unit: 'C' },
    { scope: 'tomorrow' },
    { measuredAtMs: sample.measuredAtMs - 1 },
  ])('does not declare a conflict with a different reading %#', async (change) => {
    const other = { ...backup, values: { tempF: { ...backup.values.tempF, ...change } } };
    for (const policy of ['agreement', 'primary'] as const) {
      const { report, delivered } = await run({
        fields: sources(policy),
        receipts: [primary, other],
        answer,
      });
      expect(delivered).toBe(policy === 'primary');
      expect(report.checks).toContainEqual(
        expect.objectContaining({
          reason: policy === 'primary' ? 'primary-uncorroborated' : 'sources-incomparable',
        }),
      );
    }
  });
  it.each([primary, backup])(
    'declines a duplicate %# instead of selecting by order',
    async (extra) => {
      const receipts = [primary, backup, { ...extra, occurrence: 'three' }];
      const { report, delivered } = await run({ fields: sources('primary'), receipts, answer });
      expect(delivered).toBe(false);
      expect(report.requestedFacts?.items[0].status).toBe('unverified');
    },
  );
  it.each(['primary', 'agreement'] as const)(
    'preserves disagreement when the answer chooses the backup under %s',
    async (policy) => {
      const { delivered, report } = await run({
        fields: sources(policy),
        receipts: [primary, backup],
        answer: { tempF: 77 },
      });
      expect(delivered).toBe(false);
      expect(report.checks).toContainEqual(
        expect.objectContaining({ reason: 'sources-disagree', disposition: 'checked-fail' }),
      );
    },
  );
  it('cannot use a backup after its grant is withdrawn', async () => {
    let seen = false;
    const { delivered, report } = await run({
      fields: sources('primary'),
      receipts: [primary, backup],
      answer,
      allowed(tool, id) {
        if (tool !== 'backup' || id === undefined) return true;
        if (seen) return false;
        seen = true;
        return true;
      },
    });
    expect(delivered).toBe(false);
    expect(report.requestedFacts?.items[0].status).toBe('unverified');
  });
});
