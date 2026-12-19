import { describe, expect, it, vi } from 'vitest';
import { explainRequestedFacts, type AnswerValidationReport } from '../../../../src/index.js';
import { asOfMs, primary, revision, run, sample, temperature } from './run.js';

const limit = 300_000;
const observed = asOfMs - 7_200_000;
const fields = [
  { ...temperature, freshness: { asOfMs, maxAgeMs: limit } },
  { ...temperature, key: 'rain', unit: 'boolean' },
];
const receipt = {
  ...primary,
  occurrence: 'private-occurrence',
  values: {
    tempF: { ...sample, measuredAtMs: observed },
    rain: { ...sample, unit: 'boolean', value: false },
    privateNotes: { ...sample, value: 'private service notes' },
  },
};
const task = { fields, receipts: [receipt], answer: { tempF: 72, rain: false } };
const gap = 'The source reported no rain. I couldn’t verify temperature for the requested time.';
const qualified =
  'The source reported no rain. At 2026-12-19T10:00:00.000Z, S1 reported 72 °F. Current temperature unknown.';

/** The host authenticates a sealed, same-run receipt and controls access to the
 * older value AND its timestamp separately from the current requested facts.
 * On replay use the recorded clock and the original historical receipt only. */
function render(
  report: AnswerValidationReport,
  content: string | undefined,
  authorizedHistory: () => typeof receipt | undefined,
) {
  const parts = explainRequestedFacts({
    report,
    content,
    authorize: (key) =>
      key === 'tempF'
        ? { label: 'temperature', unit: ' °F', scoped: true }
        : key === 'rain'
        ? { label: 'rain', scoped: true }
        : undefined,
  });
  if (!parts || !content || parts.length !== 2) return;
  const [current, rain] = parts;
  const item = report.requestedFacts?.items.find((row) => row.field === 'tempF');
  const value = item?.checkIndex === undefined ? undefined : report.checks[item.checkIndex];
  const time = item?.timeCheckIndex === undefined ? undefined : report.checks[item.timeCheckIndex];
  const fallback = rain.text + ' ' + current.text;
  if (
    current.status !== 'unverified' ||
    current.lookup !== 'returned' ||
    current.time !== 'contradiction' ||
    value?.id !== 'tempF:observation@1' ||
    value.path !== '/tempF' ||
    value.disposition !== 'checked-pass' ||
    value.reason !== 'matches-current' ||
    time?.id !== 'age.tempF:freshness@1' ||
    time.path !== '/tempF' ||
    time.disposition !== 'checked-fail' ||
    time.reason !== 'stale-reading'
  )
    return fallback;
  const source = authorizedHistory();
  if (
    !source ||
    source.tool !== temperature.tool ||
    source.occurrence !== receipt.occurrence ||
    source.revision !== revision
  )
    return fallback;
  const older = source.values.tempF;
  if (
    older.subject !== temperature.subject ||
    older.scope !== temperature.scope ||
    older.unit !== temperature.unit ||
    older.value !== JSON.parse(content).tempF ||
    older.measuredAtMs !== receipt.values.tempF.measuredAtMs ||
    !Number.isFinite(older.value) ||
    !Number.isSafeInteger(older.measuredAtMs) ||
    !Number.isFinite(new Date(older.measuredAtMs).valueOf()) ||
    asOfMs - older.measuredAtMs <= limit
  )
    return fallback;
  return (
    rain.text +
    ' At ' +
    new Date(older.measuredAtMs).toISOString() +
    ', S1 reported ' +
    older.value +
    ' °F. Current temperature unknown.'
  );
}

describe('separately permitted historical qualification in a partial reply', () => {
  it('preserves the independent fact and qualifies the measured value live and on replay', async () => {
    const result = await run({ ...task, mode: 'observe' });
    expect(result.reopened.standing).toBe('not-sure');
    expect(result.report.requestedFacts?.status).toBe('partial');
    for (const report of [result.report, result.saved.snapshot.sharedState.answerValidation]) {
      const text = render(report, result.content, () => receipt);
      expect(text).toBe(qualified);
      expect(text).not.toMatch(/private|turn-2|12:00:00/);
      expect(render(report, result.content, () => undefined)).toBe(gap);
    }
    expect(result.read).toHaveBeenCalledTimes(1);
  });
  it('shows no older value or time for a foreign, changed, malformed or current receipt', async () => {
    const { report, content } = await run({ ...task, mode: 'observe' });
    for (const changed of [
      { ...receipt, revision: 'another' },
      { ...receipt, occurrence: 'another' },
      { ...receipt, tool: 'other' },
      ...[
        { subject: 'other' },
        { scope: 'forecast' },
        { value: 75 },
        { measuredAtMs: NaN },
        { measuredAtMs: observed - 60_000 },
        { measuredAtMs: asOfMs + 1 },
        { measuredAtMs: asOfMs - limit },
      ].map((change) => ({
        ...receipt,
        values: { ...receipt.values, tempF: { ...receipt.values.tempF, ...change } },
      })),
    ])
      expect(render(report, content, () => changed)).toBe(gap);
  });
  it('cannot qualify an enforcing refusal, even when given the rejected bytes', async () => {
    const { report, content } = await run(task);
    const authorize = vi.fn(() => receipt);
    expect(content).toBeUndefined();
    expect(render(report, content, authorize)).toBeUndefined();
    expect(render(report, JSON.stringify(task.answer), authorize)).toBeUndefined();
    expect(authorize).not.toHaveBeenCalled();
  });
  it('keeps the timestamp hidden for a changed candidate or unavailable time decision', async () => {
    const { report, content } = await run({ ...task, mode: 'observe' });
    const authorize = vi.fn(() => receipt);
    expect(render(report, content?.replace('72', '75'), authorize)).toBeUndefined();
    const copy = structuredClone(report);
    const index = copy.requestedFacts!.items[0].timeCheckIndex!;
    Object.assign(copy.checks[index], { reason: 'REDACTED' });
    expect(render(copy, content, authorize)).toBe(gap);
    expect(authorize).not.toHaveBeenCalled();
  });
});
