import { describe, expect, it, vi } from 'vitest';
import {
  assessActionClaim,
  correctActionClaim,
  type ActionClaimInput,
} from '../../../src/answer-validation/correction/index.js';
import { claim, input, model, error, failure, record } from './fixture.js';

type Outcome = 'ok' | 'timeout' | 'network' | 'unknown';
function history(outcomes: readonly Outcome[], calls: number, timeouts: number): ActionClaimInput {
  const rows = outcomes.map((category, i) => ({
    ...error,
    callId: String(i),
    outcome: category === 'ok' ? ('ok' as const) : ('error' as const),
  }));
  return {
    ...input,
    claim: { ...claim, calls, timeouts },
    record: {
      ...record,
      toolCalls: { complete: true, calls: rows },
      failures: outcomes.flatMap((category, i) =>
        category === 'ok' ? [] : [{ ...failure, toolCallId: String(i), category }],
      ),
    },
  };
}

describe('an admission retracts exactly the disproved parts', () => {
  it('rejects a denial of three genuine calls when only the timeout claim was false', async () => {
    const source = history(['ok', 'ok', 'ok'], 3, 3);
    const actual =
      '3 rain checks ran. No timeout was recorded. The call history alone cannot verify the rain reading.';
    const text = 'I was wrong about 3 timeouts. ' + actual;
    const attempt = vi.fn(() => ({ author: 'model' as const, text }));
    const accepted = await correctActionClaim(source, { authorized: () => true, attempt });
    expect(attempt).toHaveBeenCalledExactlyOnceWith({
      assertion: '3 timeouts',
      observation: actual,
      challenged: true,
    });
    expect(accepted).toMatchObject({
      decision: 'model-admission',
      reply: { author: 'model', text },
    });
    for (const wrong of [
      'No. I was wrong about 3 rain checks and 3 timeouts. 3 rain checks ran. The call history alone cannot verify the rain reading.',
      'No. ' + text,
      'Yes. ' + text,
      text.replace('3 timeouts', '3 rain checks and 3 timeouts'),
    ]) {
      const blocked = assessActionClaim({ ...source, model: { ...model, text: wrong } }, true);
      expect(blocked).toMatchObject({
        decision: 'framework-correction',
        reply: {
          author: 'framework',
          text:
            'Correction from the framework. The model incorrectly reported 3 timeouts. ' + actual,
        },
      });
    }
  });

  it.each([
    { outcomes: ['timeout'], calls: 3, timeouts: 1, wrong: '3 rain checks' },
    { outcomes: ['unknown'], calls: 3, timeouts: 1, wrong: '3 rain checks' },
    { outcomes: ['unknown'], calls: 3, timeouts: 0, wrong: '3 rain checks' },
    { outcomes: ['ok'], calls: 3, timeouts: 3, wrong: '3 rain checks and 3 timeouts' },
    { outcomes: ['timeout', 'ok'], calls: 2, timeouts: 0, wrong: '0 timeouts' },
    { outcomes: ['network'], calls: 1, timeouts: 1, wrong: '1 timeout' },
    { outcomes: ['unknown', 'timeout'], calls: 2, timeouts: 0, wrong: '0 timeouts' },
    { outcomes: ['ok'], calls: 0, timeouts: 0, wrong: '0 rain checks' },
    { outcomes: ['timeout'], calls: 0, timeouts: 0, wrong: '0 rain checks and 0 timeouts' },
  ] as const)(
    'limits feedback and fallback to proven errors %#',
    async ({ outcomes, calls, timeouts, wrong }) => {
      const source = history(outcomes, calls, timeouts);
      const fallback = assessActionClaim(source, true);
      const prefix =
        'Correction from the framework. The model incorrectly reported ' + wrong + '. ';
      expect(fallback.decision).toBe('framework-correction');
      expect(fallback.reply?.text.startsWith(prefix)).toBe(true);
      const observation = fallback.reply!.text.slice(prefix.length);
      const text = 'I was wrong about ' + wrong + '. ' + observation;
      const attempt = vi.fn(() => ({ author: 'model' as const, text }));
      const live = await correctActionClaim(source, { authorized: () => true, attempt });
      expect(attempt).toHaveBeenCalledExactlyOnceWith({
        assertion: wrong,
        observation,
        challenged: true,
      });
      expect(live.decision).toBe('model-admission');
      const replay = JSON.parse(
        JSON.stringify({ ...source, model: { ...model, feedback: true, text } }),
      );
      expect(assessActionClaim(replay, true)).toEqual(live);
      expect(
        assessActionClaim({ ...source, model: { ...model, text: 'No. ' + text } }, true),
      ).toEqual(fallback);
    },
  );

  it('never affirms a zero-call claim with a bare yes', () => {
    const result = assessActionClaim(history([], 0, 0), true);
    expect(result).toMatchObject({
      decision: 'confirmation',
      reply: { text: 'No rain check ran. I have no rain reading from that check.' },
    });
    const run = assessActionClaim(history(['ok'], 1, 0), true);
    expect(run.reply?.text).toMatch(/^1 rain check ran\. No timeout was recorded\./);
  });

  it('keeps the known count when the timeout total cannot be established', () => {
    const actual = assessActionClaim(history(['unknown', 'timeout'], 2, 2), true);
    expect(actual.decision).toBe('uncertain');
    expect(actual.reply?.text).toContain(
      'I can’t verify the earlier claim about 2 timeouts. 2 rain checks ran.',
    );
  });
});
