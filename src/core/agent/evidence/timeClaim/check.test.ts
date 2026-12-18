import { describe, expect, it, vi } from 'vitest';
import type { TimeClaimOptions, TimeClaimRange } from '../../../../time/claim.js';
import { toInclusive } from '../../../../time/range.js';
import { checkTimeClaim } from '../timeClaim.js';
import { validateTimeClaim } from '../timeClaimOptions.js';

const day = { from: '2026-12-17T00:00:00Z', to: '2026-12-18T00:00:00Z' };
const hour = { from: '2026-12-17T23:00:00Z', to: day.to };
const call = {
  toolName: 'read',
  toolCallId: 'one',
  callOccurrenceKey: [1, 2, 3, 4, 0],
  turn: 1,
  iteration: 1,
};
const plan: TimeClaimOptions = {
  id: 'reading',
  tool: 'read',
  subject: 'Lab',
  metric: 'latency',
  unit: 'ms',
  aggregation: 'mean',
  revision: 'r1',
  allowed: () => true,
  read: () => day,
};
const draft = 'The reading applies to all 24 hours.';
type Scope = Parameters<typeof checkTimeClaim>[0];

function fixture(read = hour, held: TimeClaimRange | 'unknown' = day) {
  const period = {
    queried: toInclusive(read),
    held: held === 'unknown' ? held : toInclusive(held),
  };
  const verdict =
    held === 'unknown' ? 'unknown' : held === hour && read === day ? 'partly-held' : 'covered';
  return {
    $getValue(key: string): unknown {
      return Object.getOwnPropertyDescriptor(this, key)?.value;
    },
    turnNumber: 1,
    sourceLinkConsumer: {
      runId: 'test',
      consumer: 'call-llm#1',
      historyPositions: [{ occurrence: call.callOccurrenceKey.join('.'), element: 1 }],
    },
    sourceLinkServedRows: [
      {
        kind: 'served',
        version: 1,
        consumer: 'call-llm#1',
        served: [{ key: 'history', elements: [[0, 2]] }],
      },
    ],
    history: [
      { role: 'user', content: 'Question' },
      {
        ...call,
        role: 'tool',
        toolResultExecution: 'returned',
        get content() {
          return JSON.stringify({ facts: [{ entity: 'Lab' }], period });
        },
      },
    ],
    enteredToolCalls: [{ callOccurrenceKey: call.callOccurrenceKey, entered: true }],
    enteredToolCallsComplete: true,
    settledToolCalls: [
      { callOccurrenceKey: call.callOccurrenceKey, execution: 'returned', delivery: 'native' },
    ],
    settledToolCallsComplete: true,
    coverageDeclared: [
      { ...call, kind: 'ledger', period, checked: [], notChecked: [], cannotCover: [] },
    ],
    findingsLedger: [
      { kind: 'clock', turn: 1, window: { ...day, source: 'control' } },
      {
        ...call,
        kind: 'call-window',
        how: 'filled',
        asked: day,
        person: { ...day, source: 'control' },
      },
      { ...call, kind: 'call' },
      { ...call, kind: 'period', verdict, argument: 'start' },
    ],
  };
}

function check(state = fixture(), overrides: Partial<TimeClaimOptions> = {}, text = draft) {
  return checkTimeClaim(state as unknown as Scope, { ...plan, ...overrides }, text);
}

describe('declared time scope', () => {
  it('preserves the requested day and separates the read, retention and claim', () => {
    const result = check().decision;
    expect(result).toMatchObject({
      status: 'overclaim',
      reason: 'read-too-short',
      asked: day,
      read: hour,
      held: day,
      claimed: day,
    });
    expect(result.line).toContain('23:00');
    expect(result.line).toContain('2026-12-18');
    expect(check(fixture(day)).decision).toMatchObject({ status: 'supported' });
    expect(check(fixture(day)).decision.line).toBeUndefined();
    expect(check(fixture(day, hour)).decision.reason).toBe('partly-held');
    expect(check(fixture(day, 'unknown')).decision.reason).toBe('retention-unknown');
    expect(check(fixture(hour, 'unknown')).decision.status).toBe('overclaim');
  });

  it('distinguishes samples from retention', () => {
    const full = fixture(day);
    expect(check(full, { samples: () => undefined }).decision.reason).toBe('samples-unavailable');
    expect(check(full, { samples: () => hour }).decision.reason).toBe('sample-gap');
    expect(check(full, { read: () => hour, samples: () => hour }).decision).toMatchObject({
      status: 'supported',
      samples: hour,
    });
  });

  it('withholds all time evidence on denied access, including withdrawal during sample lookup', () => {
    let allowed = false;
    const samples = vi.fn(() => {
      allowed = false;
      return hour;
    });
    const options = { allowed: () => allowed, samples };
    const denied = { id: 'reading', status: 'not-checked', reason: 'permission-denied' };
    expect(check(fixture(), options).decision).toEqual(denied);
    expect(samples).not.toHaveBeenCalled();
    allowed = true;
    expect(check(fixture(), options).decision).toEqual(denied);
    expect(samples).toHaveBeenCalledTimes(1);
  });

  it('never borrows declarations across repeated IDs, ambiguous calls, or rewritten settlements', () => {
    const crossed = fixture();
    crossed.coverageDeclared[0]!.callOccurrenceKey = [1, 2, 3, 4, 1];
    expect(check(crossed).decision.status).toBe('not-checked');
    const repeated = fixture();
    repeated.findingsLedger.push({ ...call, kind: 'call', callOccurrenceKey: [1, 2, 3, 4, 1] });
    expect(check(repeated).decision.reason).toBe('ambiguous-call');
    const altered = fixture();
    altered.settledToolCalls[0]!.delivery = 'rewritten';
    expect(check(altered).decision.status).toBe('not-checked');
  });

  it('credits only the same source occurrence and same declared claim after revision', () => {
    const original = check().decision;
    const retry = (read: TimeClaimOptions['read'], previous = original) =>
      checkTimeClaim(fixture() as unknown as Scope, { ...plan, read }, draft, previous).decision;
    expect(retry(() => hour)).toMatchObject({
      repair: 'repaired',
      status: 'supported',
      asked: day,
      read: hour,
    });
    expect(retry(() => hour).line).toContain('23:00');
    expect(retry(() => day).repair).toBe('unresolved');
    expect(retry(() => undefined).repair).toBe('unconfirmed');
    expect(retry(() => null).repair).toBe('removed');
    expect(retry(() => hour, { ...original, callOccurrenceKey: [1, 2, 3, 4, 1] }).repair).toBe(
      'unconfirmed',
    );
  });

  it('pins the first approved samples to this occurrence and rechecks access on retry', () => {
    const samples = vi.fn().mockReturnValueOnce(hour).mockReturnValue(day);
    let granted = true;
    const options = { ...plan, samples, allowed: () => granted };
    const state = fixture(day) as unknown as Scope;
    const original = checkTimeClaim(state, options, draft).decision;
    expect(original.reason).toBe('sample-gap');
    const retry = (claim: TimeClaimRange) =>
      checkTimeClaim(state, { ...options, read: () => claim }, draft, original).decision;
    expect(retry(day)).toMatchObject({ status: 'overclaim', repair: 'unresolved', samples: hour });
    expect(retry(hour)).toMatchObject({ status: 'supported', repair: 'repaired', samples: hour });
    granted = false;
    expect(retry(hour)).toEqual({
      id: plan.id,
      status: 'not-checked',
      reason: 'permission-denied',
      repair: 'unconfirmed',
    });
    expect(samples).toHaveBeenCalledTimes(1);
  });

  it('does not credit a change of evidence as a correction of the answer', () => {
    const original = check().decision;
    const state = fixture(day) as unknown as Scope;
    for (const claim of [day, hour]) {
      expect(
        checkTimeClaim(state, { ...plan, read: () => claim }, draft, original).decision.repair,
      ).toBe('unconfirmed');
    }
  });

  it('admits only the exact duration numeral in the host projection', () => {
    const duration = (text: string) =>
      check(fixture(), { read: () => ({ ...day, durationStart: text.indexOf('24') }) }, text)
        .duration;
    expect(duration('⏱ 24 hours and 24 ms')).toEqual({ start: 2, end: 4 });
    for (const text of [
      '-24 hours',
      '1.24 hours',
      '124 hours',
      '24 hoursX',
      '24 seconds',
      '24 ms',
      '24hours',
      '1,24 hours',
    ]) {
      expect(duration(text), text).toBeUndefined();
    }
  });

  it('detaches configuration and refuses unknown settings, accessors and invalid projections', () => {
    const options = { ...plan };
    const frozen = validateTimeClaim(options);
    options.id = 'changed';
    expect(frozen.id).toBe(plan.id);
    expect(() => validateTimeClaim({ ...plan, other: true } as TimeClaimOptions)).toThrow();
    expect(() => validateTimeClaim({ ...plan, revision: '' })).toThrow();
    expect(() =>
      validateTimeClaim({
        ...plan,
        get unit() {
          return 'ms';
        },
      }),
    ).toThrow();
    expect(check(fixture(), { read: () => ({ ...day, to: day.from }) }).decision.reason).toBe(
      'invalid-claim',
    );
  });

  it('never turns a gap, empty result or pending result into interval support', () => {
    for (const fact of [
      { empty: 'declared-absent' },
      { empty: 'empty-undeclared' },
      { gap: true },
      { reportedStatus: 'partial' },
      { reportedStatus: 'pending' },
      { outcome: 'refused' },
      { outcome: 'failed' },
    ]) {
      const state = fixture(day);
      Object.assign(state.settledToolCalls[0], fact);
      expect(check(state).decision.status, JSON.stringify(fact)).toBe('not-checked');
    }
    const state = fixture(day);
    Object.assign(state.coverageDeclared[0], { inProgress: [{ short: 'running' }] });
    expect(check(state).decision.status).toBe('not-checked');
  });

  it('keeps a demonstrated retention failure distinct from a sample gap', () => {
    const state = fixture(day, { from: '2026-12-14T00:00:00Z', to: '2026-12-15T00:00:00Z' });
    Object.assign(state.findingsLedger[3], { verdict: 'not-held' });
    Object.assign(state.settledToolCalls[0], { empty: 'declared-absent' });
    expect(check(state).decision).toMatchObject({ status: 'overclaim', reason: 'not-held' });
    expect(check(fixture(day, hour), { read: () => hour }).decision.status).toBe('supported');
  });

  it('does not round away sub-millisecond differences or infer a step from text', () => {
    const state = fixture(day);
    state.coverageDeclared[0].period.queried = toInclusive(day, 60_000);
    state.coverageDeclared[0].period.held = toInclusive(day, 60_000);
    const checkMinute = (range: TimeClaimRange) =>
      checkTimeClaim(state as unknown as Scope, { ...plan, read: () => range }, draft, undefined, {
        granularity: '1m',
      });
    expect(checkMinute(day).decision.status).toBe('supported');
    expect(checkMinute({ ...day, to: '2026-12-18T00:00:00.000000001Z' }).decision.status).toBe(
      'overclaim',
    );
    expect(checkMinute({ ...day, to: '2026-12-18T01:00:00+01:00' }).decision.status).toBe(
      'supported',
    );
  });

  it('declines rejected promises from untyped host callbacks without leaking rejections', async () => {
    const reject = async () => {
      throw new Error('host detail');
    };
    for (const key of ['read', 'allowed', 'samples']) {
      const result = check(fixture(day), { [key]: reject }).decision;
      expect(result.status).toBe('not-checked');
      expect(JSON.stringify(result)).not.toContain('host detail');
    }
    await Promise.resolve();
  });
});
