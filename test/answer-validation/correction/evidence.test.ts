import { describe, expect, it } from 'vitest';
import {
  assessActionClaim,
  type ActionClaimInput,
} from '../../../src/answer-validation/correction/index.js';
import { claim, input, model, failure, error, prior, record } from './fixture.js';

type RecordView = NonNullable<ActionClaimInput['record']>;
const calls = [error, { ...error, callId: 'call-2' }, { ...error, callId: 'call-3' }];
const failures = calls.map(({ callId }) => ({ ...failure, toolCallId: callId }));
const saved: RecordView = { ...record, toolCalls: { complete: true, calls }, failures };
const check = (from: RecordView) => assessActionClaim({ ...input, record: from, model }, true);

describe('one claim and the completed run it refers to', () => {
  it('confirms three genuine timeouts, even if a supposed admission says otherwise', () => {
    const actual = check(saved);
    expect(actual).toMatchObject({
      verdict: 'confirmed',
      decision: 'confirmation',
      reply: { author: 'framework' },
    });
    expect(actual.reply?.text).toContain('Yes. 3 rain checks ran. 3 failed. 3 timed out.');
    expect(
      assessActionClaim({ ...input, record: saved, challenged: false }, true).reply,
    ).toBeUndefined();
  });

  it('one failed call disproves three attempts without supplying a timeout or reason', () => {
    const actual = check({ ...record, toolCalls: { complete: true, calls: [error] } });
    expect(actual.decision).toBe('framework-correction');
    expect(actual.reply?.text).toContain(
      '1 rain check ran. It failed. The cause of one failure is unknown.',
    );
    expect(actual.reply?.text).not.toMatch(/timed out|retry|internal_rain|call-1/);
  });

  it('does not infer a timeout from an error, even with a matching call count', () => {
    expect(check({ ...saved, failures: failures.slice(0, 2) })).toMatchObject({
      verdict: 'unverified',
      decision: 'uncertain',
    });
    expect(
      check({ ...saved, failures: [...failures.slice(1), { ...failure, category: 'unknown' }] })
        .verdict,
    ).toBe('unverified');
    expect(check({ ...saved, failures: [{ ...failure, category: 'network' }] }).verdict).toBe(
      'contradicted',
    );
    const exact = assessActionClaim(
      {
        ...input,
        claim: { ...claim, timeouts: 2 },
        record: { ...saved, failures: [...failures.slice(1), { ...failure, category: 'auth' }] },
      },
      true,
    );
    expect(exact.verdict).toBe('confirmed');
  });

  it('counts only executions of that tool, with failures distinct from returns and proposals', () => {
    const toolCalls: RecordView['toolCalls'] = {
      complete: true,
      calls: [
        error,
        { ...error, callId: 'not-entered', outcome: 'not-run' },
        { ...error, callId: 'other', name: 'other-tool', outcome: 'ok' },
        { ...error, callId: 'returned', outcome: 'ok' },
      ],
    };
    const { timeouts, ...countsOnly } = claim;
    expect(timeouts).toBe(3);
    expect(
      assessActionClaim(
        { ...input, claim: { ...countsOnly, calls: 2 }, record: { ...record, toolCalls } },
        true,
      ).verdict,
    ).toBe('confirmed');
    const actual = check({ ...record, toolCalls });
    expect(actual.reply?.text).toContain('2 rain checks ran. 1 failed.');
    expect(actual.reply?.text).not.toContain('no rain reading');
  });

  it('keeps a later success out of the original claim', () => {
    const later = {
      ...record,
      runId: 'later',
      toolCalls: { complete: true, calls: [{ ...error, outcome: 'ok' as const }] },
    };
    expect(check(later).decision).toBe('uncertain');
    expect(check(record).decision).toBe('model-admission');
  });

  it.each([
    ['different run', { ...saved, runId: 'other' }],
    ['duplicate', { ...saved, toolCalls: { complete: true, calls: [error, error] } }],
    ['incomplete', { ...saved, toolCalls: { complete: false, calls: [] } }],
    ['pending', { ...saved, completed: false }],
    ['still open', { ...record, toolCalls: { complete: true, calls: [], inFlight: ['r'] } }],
    [
      'redacted id',
      { ...record, toolCalls: { complete: true, calls: [{ ...error, callId: 'REDACTED' }] } },
    ],
    [
      'redacted name',
      { ...record, toolCalls: { complete: true, calls: [{ ...error, name: '[REDACTED]' }] } },
    ],
    [
      'invalid outcome',
      { ...record, toolCalls: { complete: true, calls: [{ ...error, outcome: 'pending' }] } },
    ],
    ['wrong tool', { ...saved, failures: [{ ...failure, toolName: 'other' }] }],
    ['wrong failure run', { ...saved, failures: failures.map((f) => ({ ...f, runId: 'other' })) }],
    ['provider receipt', { ...saved, failures: [{ ...failure, toolCallId: 'provider-call' }] }],
    ['duplicate failure', { ...saved, failures: [...failures, failure] }],
    ['no matching execution', { ...record, failures: [failure] }],
    ['unclassified failures', { ...saved, failures: [] }],
  ] as const)('does not settle the challenge with %s', (_, source) => {
    expect(check(source as RecordView)).toMatchObject({
      decision: 'uncertain',
      verdict: 'unverified',
      reply: { author: 'framework' },
    });
  });

  it('leaves absence of the source distinct from zero calls', () => {
    expect(assessActionClaim({ prior, claim, challenged: true }, true).reply?.text).toBe(
      'I can’t verify the earlier claim about 3 rain checks and 3 timeouts.',
    );
  });

  it.each([
    { ...claim, messageId: 'other' },
    { ...claim, runId: 'other' },
    { ...claim, calls: -1 },
    { ...claim, calls: 2.5 },
    { ...claim, timeouts: 4 },
    { ...claim, displayName: 'RAIN\nsecret' },
    { ...claim, displayName: 'rain. It timed out' },
    { ...claim, displayName: 'REDACTED' },
    { ...claim, displayName: 'X'.repeat(61) },
    { ...claim, displayName: 'CPU\u202E' },
  ])('does not attribute a malformed or unlinked claim %#', (bad) => {
    const actual = assessActionClaim({ ...input, claim: bad, model }, true);
    expect(actual.decision).toBe('uncertain');
    expect(actual.reply?.text).toBe('I can’t verify what was shown about that check.');
  });

  it('never invokes own accessors or an inherited description from a stored record', () => {
    let read = false;
    const malformed = {
      ...input,
      get claim() {
        read = true;
        return claim;
      },
    };
    expect(assessActionClaim(malformed, true).decision).toBe('withheld');
    expect(assessActionClaim(Object.create(input), true).decision).toBe('withheld');
    expect(read).toBe(false);
  });
});
