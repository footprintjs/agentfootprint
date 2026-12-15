import { describe, expect, it } from 'vitest';
import { decide, type Visit } from './chart.js';
import { explainStanding, standingFor } from './index.js';
import type { AnswerAssessment } from '../types.js';

describe('STAND decision paths', () => {
  it('keeps the old precedence across all combinations, including overlapping reasons', () => {
    const seen = new Set<string>();
    for (let mask = 0; mask < 32; mask++) {
      const withheld = !!(mask & 1),
        hasReason = !!(mask & 2),
        needsInput = !!(mask & 4);
      const supported = !!(mask & 8),
        ran = !!(mask & 16);
      const steps: Visit[] = [];
      const actual = decide({ withheld, hasReason, needsInput, supported, ran }, steps);
      const expected = withheld
        ? 'not-assessed'
        : hasReason
        ? needsInput
          ? 'ask'
          : 'not-sure'
        : supported
        ? 'known'
        : ran
        ? 'consistent'
        : 'not-assessed';
      expect(actual.standing).toBe(expected);
      expect(steps.at(-1)?.next).toBe(expected);
      expect(steps[0].question).toBe('withheld');
      for (const [index, step] of steps.entries()) {
        if (index > 0) expect(steps[index - 1].next).toBe(step.question);
        seen.add(step.question + '/' + String(step.yes));
      }
    }
    expect(seen.size).toBe(10);
  });
  it('stops at withheld evidence without reading hidden fields', () => {
    const stop = (): never => {
      throw new Error('private');
    };
    const steps: Visit[] = [];
    expect(
      standingFor(
        {
          keptOut: ['history'],
          get reasons() {
            return stop();
          },
          get checked() {
            return stop();
          },
          get support() {
            return stop();
          },
        },
        steps,
      ),
    ).toEqual({ standing: 'not-assessed', assessment: 'not-applicable' });
    expect(steps).toEqual([{ question: 'withheld', yes: true, next: 'not-assessed' }]);
  });
  it('explains only an agreeing summary and never copies a digest or a witness', () => {
    const value: AnswerAssessment = {
      turnFrom: 'person',
      assessment: 'unknown',
      standing: 'ask',
      reasons: [
        { reason: 'answer-check-failed', witness: [], source: { kind: 'answer' } },
        { reason: 'asked', witness: [], source: { kind: 'run' } },
      ],
      checked: [],
    };
    expect(explainStanding(value)).toEqual([
      { question: 'withheld', yes: false, next: 'hasReason' },
      { question: 'hasReason', yes: true, next: 'needsInput' },
      { question: 'needsInput', yes: true, next: 'ask' },
    ]);
    expect(explainStanding({ ...value, standing: 'known' })).toBeUndefined();
    expect(explainStanding({ ...value, assessment: 'unrefuted' })).toBeUndefined();
    const known: AnswerAssessment = {
      ...value,
      reasons: [],
      standing: 'known',
      assessment: 'known',
      support: { kind: 'answer-validation', reportDigest: 'private' },
    };
    expect(explainStanding(known)?.at(-1)?.next).toBe('known');
    expect(JSON.stringify(explainStanding(known))).not.toContain('private');
  });
});
