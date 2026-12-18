import { describe, expect, it } from 'vitest';
import type { TimeClaimDecision } from '../../../../time/claim.js';
import { timeClaimLine } from '../../../../time/claimLine.js';
import { assessAnswer, assessLive } from '../assess.js';
import { assessmentDataOf, standingFactsOf, standingLineOf } from '../compose.js';

const day = { from: '2026-12-17T00:00:00Z', to: '2026-12-18T00:00:00Z' };
const hour = { from: '2026-12-17T23:00:00Z', to: day.to };
const call = { toolCallId: 'read', callOccurrenceKey: [1, 2, 3, 4, 0] as const };
const answerValidation = { status: 'passed', mode: 'enforce', candidateDigest: 'answer' };
const supported: TimeClaimDecision = {
  id: 'measurement',
  ...call,
  status: 'supported',
  reason: 'scope-supported',
  asked: day,
  read: hour,
  held: day,
  claimed: hour,
};
const overclaim: TimeClaimDecision = {
  ...supported,
  status: 'overclaim',
  reason: 'read-too-short',
  claimed: day,
};
const withLine = (decision: TimeClaimDecision) => {
  const line = timeClaimLine(decision);
  return line ? { ...decision, line } : decision;
};
function reopen(timeScope: readonly unknown[]) {
  const state = { answerValidation, timeScope };
  return assessAnswer(JSON.parse(JSON.stringify({ snapshot: { sharedState: state } })));
}
function lineOf(result: ReturnType<typeof assessAnswer>) {
  return standingLineOf(assessmentDataOf(result), [], false, standingFactsOf(result, new Map()));
}

describe('time claim evidence after reopen', () => {
  it('retains both decisions but only the final one can contradict an independent validation pass', () => {
    const first = withLine(overclaim);
    const last = withLine({ ...supported, repair: 'repaired' });
    expect(reopen([first]).standing).toBe('not-sure');
    const result = reopen([first, last]);
    expect(result.timeScope).toEqual([first, last]);
    expect(result.reasons).toEqual([]);
    expect(reopen([first, withLine({ ...overclaim, repair: 'unresolved' })]).reasons).toMatchObject(
      [{ reason: 'unsupported-claim', witness: [{ key: 'timeScope', path: '/1/status' }] }],
    );
  });

  it('rejects a widened claim even when the saved scope line is unchanged', () => {
    const last = withLine({ ...supported, repair: 'repaired' });
    const edited = { ...last, claimed: day };
    expect(timeClaimLine(edited)).toBe(last.line);
    for (const rows of [
      [withLine(overclaim), edited],
      [withLine({ ...supported, claimed: day })],
      [withLine({ ...supported, claimed: day, read: day, held: hour })],
      [withLine({ ...supported, claimed: day, read: day, samples: hour })],
      [withLine(overclaim), { ...last, callOccurrenceKey: [1, 2, 3, 4, 1] }],
      [withLine(overclaim), withLine({ ...last, held: hour })],
      [withLine({ ...overclaim, samples: hour }), { ...last, samples: day }],
    ]) {
      const result = reopen(rows);
      expect(result.timeScope).toBeUndefined();
      expect(result.standing).toBe('not-sure');
      expect(result.reasons.map((r) => r.reason)).toEqual(['claim-unsettled']);
    }
  });

  it('never reproduces arbitrary stored text, incomplete rows or withheld intervals', () => {
    const valid = withLine(supported);
    for (const invalid of [
      { ...valid, line: 'Invented wording.' },
      { ...valid, line: 'x'.repeat(513) },
      { ...valid, id: 'a'.repeat(65) },
      { ...valid, read: { from: day.from } },
      { ...valid, status: 'not-checked', reason: 'permission-denied' },
    ])
      expect(reopen([invalid]).timeScope).toBeUndefined();
    expect(reopen([valid, valid, valid]).timeScope).toBeUndefined();
    const live = assessLive({ sharedState: { timeScope: [valid] } }, undefined, () => '[REDACTED]');
    expect(live.timeScope).toBeUndefined();
    expect(JSON.stringify(live)).not.toContain(hour.from);
  });

  it('keeps a denied comparison separate from a validator failure', () => {
    const result = reopen([
      { id: supported.id, status: 'not-checked', reason: 'permission-denied' },
    ]);
    expect(result.reasons.map((r) => r.reason)).toEqual(['claim-unsettled']);
    expect(lineOf(result)).toContain('the time scope of the answer was not checked');
    expect(lineOf(result)).not.toContain('answer checks');
  });

  it('shows a sample gap on a full read, once, even if the scoped claim is supported', () => {
    const decision = withLine({ ...supported, read: day, samples: hour });
    const sharedState = {
      answerValidation,
      timeScope: [decision],
      settledToolCalls: [{ ...call, execution: 'returned', delivery: 'native' }],
      settledToolCallsComplete: true,
      enteredToolCalls: [{ ...call, entered: true }],
      enteredToolCallsComplete: true,
    };
    const result = assessAnswer({ snapshot: { sharedState } });
    expect(result.timeScope?.[0]?.status).toBe('supported');
    expect(result.reasons).toMatchObject([
      { reason: 'coverage-gap', witness: [{ key: 'timeScope', path: '/0/samples/from' }] },
    ]);
    expect(lineOf(result)).toContain('the reported samples do not cover the requested period');
    expect(lineOf(result).split(decision.line!)).toHaveLength(2);
    expect(assessmentDataOf(result)).not.toHaveProperty('timeScope');
  });
});
