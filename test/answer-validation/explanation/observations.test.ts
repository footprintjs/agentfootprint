import { describe, expect, it } from 'vitest';
import { explainRequestedFacts } from '../../../src/answer-validation/explanation/index.js';
import { decideDelivery } from '../../../src/hosting/answerDelivery/decision.js';
import { assessAnswer } from '../../../src/observe.js';
import {
  describedResult,
  type AnswerValidationReport,
  type ObservationReceipt,
} from '../../../src/index.js';
import { now, primary, run, sample, temperature } from '../verification/observation/run.js';

const answer = { tempF: 72 };
const backup = {
  ...primary,
  tool: 'private-backup',
  occurrence: 'private-two',
  values: { tempF: { ...sample, value: 77 } },
};
const fields = [{ ...temperature, compare: { tool: backup.tool, policy: 'primary' as const } }];
const plain = 'The primary reading for temperature was 72°F.';
const limited = plain + ' I couldn’t verify it independently.';
const typedPrimary = (r: ObservationReceipt) =>
  r.tool === primary.tool
    ? describedResult({
        facts: [{ entity: 'S1', tempF: r.values.tempF.value }],
        provenance: { source: r.tool, measuredAt: now },
      })
    : r.values;
function display(report: AnswerValidationReport, discloseComparison = false, scoped = true) {
  return explainRequestedFacts({
    report,
    content: JSON.stringify(answer),
    authorize: () => ({ label: 'temperature', unit: '°F', scoped, discloseComparison }),
  })?.[0];
}

describe('an authorized observation, its comparison, and what is visible', () => {
  it.each([false, true])(
    'distinguishes no refresh from withheld evidence, scope %s',
    async (scoped) => {
      const { report, delivered } = await run({
        fields: [temperature],
        receipts: [primary],
        calls: [],
        answer,
        mode: 'observe',
      });
      expect(delivered).toBe(true);
      const index = report.requestedFacts!.items[0].checkIndex!;
      expect(report.checks[index]).toMatchObject({
        disposition: 'unreachable',
        reason: 'missing-evidence',
      });
      expect(display(report, false, scoped)).toMatchObject({
        valueShown: false,
        status: 'unverified',
        lookup: scoped ? 'no-lookup' : 'unavailable',
        text: scoped
          ? 'I didn’t check temperature.'
          : 'I can’t verify whether the temperature check ran.',
      });
      Object.assign(report.checks[index], { reason: 'access-denied' });
      expect(display(report, false, scoped)?.lookup).toBe('unavailable');
    },
  );

  it('does not make a no-lookup assertion from missing evidence after dispatch', async () => {
    const { report } = await run({
      fields: [temperature],
      receipts: [primary],
      calls: [{ name: primary.tool, id: 'different' }],
      answer,
      mode: 'observe',
      allowed: () => true,
    });
    expect(report.requestedFacts?.items[0].lookup).toBe('returned');
    expect(display(report)?.lookup).toBe('unavailable');
  });

  it.each([false, true])(
    'qualifies the primary value and discloses disagreement only with permission, reversed %s',
    async (reverse) => {
      const receipts = reverse ? [backup, primary] : [primary, backup];
      const { report, saved } = await run({ fields, receipts, answer });
      expect(display(report)).toMatchObject({
        valueShown: true,
        status: 'supported',
        text: limited,
      });
      expect(display(report, true)?.text).toBe(plain + ' A second reading disagrees.');
      expect(display(saved.snapshot.sharedState.answerValidation, true)).toEqual(
        display(report, true),
      );
      expect(display(report, true, false)?.valueShown).toBe(false);
      expect(JSON.stringify(display(report, true))).not.toMatch(/private|77|primary-disputed/);
      const index = report.requestedFacts!.items[0].checkIndex!;
      Object.assign(report.checks[index], { reason: 'REDACTED' });
      expect(display(report, true)?.valueShown).toBe(false);
      expect(display(report, true)?.text).not.toMatch(/72|disagree/);
    },
  );

  it('identifies lack of corroboration without claiming that incomparable readings disagree', async () => {
    const other = { ...backup, values: { tempF: { ...sample, subject: 'S2', value: 77 } } };
    const { report } = await run({ fields, receipts: [primary, other], answer });
    expect(display(report)?.text).toBe(limited);
    expect(display(report, true)?.text).toBe(
      'The primary reading for temperature was 72°F. I couldn’t confirm this reading with a second source.',
    );
  });

  it.each([
    ['S1', ' A second reading disagrees.'],
    ['S2', ' I couldn’t confirm this reading with a second source.'],
  ])(
    'keeps a supported primary distinct from a verified answer on replay, peer %s',
    async (subject, notice) => {
      const peer = { ...backup, values: { tempF: { ...sample, subject, value: 77 } } };
      const { saved, reopened, content } = await run({
        fields,
        receipts: [primary, peer],
        answer,
        typed: typedPrimary,
      });
      const report = saved.snapshot.sharedState.answerValidation;
      expect(report.requestedFacts.status).toBe('covered');
      expect(reopened.standing).toBe('not-sure');
      expect(reopened.support).toBeUndefined();
      expect(reopened.reasons).toMatchObject([
        {
          reason: 'check-unreachable',
          witness: [
            {
              kind: 'state',
              key: 'answerValidation',
              path: '/checks/' + report.requestedFacts.items[0].checkIndex,
            },
          ],
        },
      ]);
      for (const grant of [false, true]) {
        const opts = {
          allowed: () => true,
          authorizeField: () => ({
            label: 'temperature',
            unit: '°F',
            scoped: true,
            discloseComparison: grant,
          }),
        };
        expect(decideDelivery(content!, reopened, report, opts)).toEqual({
          kind: 'review',
          text:
            'Unable to verify the full answer. Human judgment required.\n' +
            (grant ? plain + notice : limited),
        });
        expect(decideDelivery(content!, reopened, report, { ...opts, mode: 'strict' })).toEqual({
          kind: 'withheld',
        });
      }
      delete report.checks[report.requestedFacts.items[0].checkIndex].reason;
      expect(assessAnswer(saved).standing).toBe('not-sure');
    },
  );

  it('respects enforcement with conflicting sources', async () => {
    const { report } = await run({
      fields: [{ ...temperature, compare: { tool: backup.tool, policy: 'agreement' } }],
      receipts: [primary, backup],
      answer,
    });
    expect(display(report, true)).toBeUndefined();
  });

  it('keeps a verified sibling alongside a disputed false without naming the peer', async () => {
    const rain = { ...fields[0], key: 'rain', unit: 'boolean' };
    const indicator = { ...sample, unit: rain.unit, value: false };
    const first = { ...primary, values: { ...primary.values, rain: indicator } };
    const second = { ...backup, values: { rain: { ...indicator, value: true } } };
    const { report, content, reopened } = await run({
      fields: [temperature, rain],
      receipts: [first, second],
      answer: { ...answer, rain: false },
    });
    const result = decideDelivery(content!, reopened, report, {
      allowed: () => true,
      authorizeField: (field) =>
        field === 'tempF'
          ? { label: 'temperature', unit: '°F', scoped: true, discloseComparison: true }
          : { label: 'rain', scoped: true },
    });
    expect(result).toEqual({
      kind: 'review',
      text:
        'Unable to verify the full answer. Human judgment required.\n' +
        'The reading for temperature was 72°F. The primary source reported no rain. I couldn’t verify it independently.',
    });
  });
});

const agreement = { ...temperature, compare: { tool: backup.tool, policy: 'agreement' as const } };
describe('the exact observation classification survives rendering', () => {
  it('withholds the disputed value when only the comparison code is lost or unknown', async () => {
    const { report } = await run({ fields, receipts: [primary, backup], answer });
    const index = report.requestedFacts!.items[0].checkIndex!;
    const check = report.checks[index] as { reason?: string };
    expect(check.reason).toBe('primary-disputed');
    delete check.reason;
    for (const reason of [undefined, 'private-outcome', 'sources-disagree', 'matches-history']) {
      if (reason) check.reason = reason;
      for (const grant of [false, true]) {
        expect(display(report, grant)).toMatchObject({
          status: 'unverified',
          valueShown: false,
          lookup: 'unavailable',
        });
        expect(display(report, grant)?.text).not.toMatch(/72|disagree|private/);
      }
    }
  });

  it('admits agreement on a returned observation', async () => {
    const { report, reopened, content } = await run({
      fields: [agreement],
      receipts: [primary, { ...backup, values: primary.values }],
      answer,
      typed: typedPrimary,
    });
    expect(display(report, true)).toMatchObject({
      valueShown: true,
      text: 'The reading for temperature was 72°F.',
    });
    expect(reopened.standing).toBe('known');
    expect(
      decideDelivery(content!, reopened, report, {
        mode: 'strict',
        allowed: () => true,
        authorizeField: () => ({ label: 'temperature', unit: '°F', scoped: true }),
      }),
    ).toEqual({ kind: 'verified', text: 'The reading for temperature was 72°F.' });
  });

  it('keeps a historical pass distinct from a returned measurement', async () => {
    const { report } = await run({
      fields: [{ ...temperature, historicalOccurrence: primary.occurrence }],
      receipts: [primary],
      calls: [],
      answer,
    });
    const item = report.requestedFacts!.items[0];
    expect(item.lookup).toBeUndefined();
    expect(display(report)?.valueShown).toBe(true);
    Object.assign(report.checks[item.checkIndex!], { reason: 'matches-current' });
    expect(display(report)?.valueShown).toBe(false);
  });

  it.each([
    ['contradiction', 'S1', 'The two readings for temperature disagree.'],
    ['unverified', 'S2', 'I couldn’t compare the two readings for temperature.'],
  ])(
    'keeps a %s under agreement visible beside an independent pass in observe mode',
    async (status, subject, text) => {
      const wind = { ...temperature, key: 'wind', unit: 'mph' };
      const draft = { ...answer, wind: 3 };
      const first = {
        ...primary,
        values: { ...primary.values, wind: { ...sample, unit: wind.unit, value: 3 } },
      };
      const second = { ...backup, values: { tempF: { ...backup.values.tempF, subject } } };
      const { report, delivered, saved } = await run({
        fields: [agreement, wind],
        receipts: [first, second],
        answer: draft,
        mode: 'observe',
      });
      expect(delivered).toBe(true);
      expect(report.requestedFacts?.status).toBe('partial');
      const render = (input: AnswerValidationReport, discloseComparison: boolean, scoped = true) =>
        explainRequestedFacts({
          report: input,
          content: JSON.stringify(draft),
          authorize: (field) =>
            field === 'tempF'
              ? { label: 'temperature', unit: '°F', scoped, discloseComparison }
              : { label: 'wind', unit: ' mph', scoped: true },
        });
      const parts = render(report, true);
      expect(parts).toMatchObject([
        { status, valueShown: false, lookup: 'returned', text },
        { status: 'supported', valueShown: true, text: 'The reading for wind was 3 mph.' },
      ]);
      expect(render(saved.snapshot.sharedState.answerValidation, true)).toEqual(parts);
      expect(render(report, false)?.[0].text).toBe('I couldn’t verify temperature.');
      expect(render(report, true, false)?.[0].lookup).toBe('unavailable');
      expect(JSON.stringify(parts)).not.toMatch(/private|72|77/);
      Object.assign(report.checks[report.requestedFacts!.items[0].checkIndex!], {
        reason: 'REDACTED',
      });
      expect(render(report, true)?.[0]).toMatchObject({ valueShown: false, lookup: 'unavailable' });
    },
  );
});
