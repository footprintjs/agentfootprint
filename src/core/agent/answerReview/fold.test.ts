/**
 * Unit tests — `answerReview/fold.ts`: the pre-answer fold reads only what
 * exists before an answer does, so it never returns a reason that rests on
 * the answer (`REASONS` source `'answer'`).
 */

import type { TypedScope } from 'footprintjs';
import { describe, expect, it } from 'vitest';

import { assessLive } from '../assessment/assess.js';
import { REASONS } from '../assessment/reasons.js';
import { answerFoldReads } from '../honesty/answerFoldReads.js';
import type { AgentState } from '../types.js';
import { preAnswerReads, preAnswerReasons, preAnswerRecordOf } from './fold.js';

const KEY = [1, 2, 3, 4, 0];

/** A committed record holding a pre-answer fact AND every kind of answer row. */
const STATE: Record<string, unknown> = {
  turnNumber: 1,
  history: [
    { role: 'user', content: 'where is alice?' },
    {
      role: 'assistant',
      content: '',
      toolCalls: [{ id: 'c1', name: 'lookup', args: {}, callOccurrenceKey: KEY }],
    },
    {
      role: 'tool',
      content: '[]',
      toolCallId: 'c1',
      toolName: 'lookup',
      callOccurrenceKey: KEY,
      toolResultExecution: 'returned',
    },
  ],
  enteredToolCalls: [{ callOccurrenceKey: KEY, entered: true }],
  enteredToolCallsComplete: true,
  settledToolCalls: [
    {
      callOccurrenceKey: KEY,
      execution: 'returned',
      delivery: 'native',
      empty: 'empty-undeclared',
    },
  ],
  settledToolCallsComplete: true,
  // The answer's own rows — none may reach the pre-answer fold.
  unsupportedValues: { candidates: [{ value: '4417' }], revised: false },
  llmLatestStopReason: 'max_tokens',
  findingsLedger: [
    { kind: 'negative-claim', turn: 1, iteration: 2 },
    { kind: 'claim-unsettled', turn: 1, iteration: 2 },
    { kind: 'steps-unfinished', turn: 1, iteration: 2 },
  ],
};

const scopeOf = (state: Record<string, unknown>) =>
  ({ $getValue: (key: string) => state[key] } as unknown as TypedScope<AgentState>);

const sourceOf = new Map(REASONS.map((entry) => [entry.reason, entry.source]));

describe('the pre-answer fold', () => {
  const reads = preAnswerReads(
    answerFoldReads({
      tools: true,
      resultLimits: true,
      retrieval: true,
      evidenceGate: true,
      answerValidation: true,
      citations: true,
      inputs: true,
      toolMiddleware: true,
      sourceNotConsulted: true,
      answerReview: true,
    }),
  );

  it('reads none of the answer keys, even with every arm on', () => {
    for (const key of [
      'unsupportedValues',
      'llmLatestStopReason',
      'answerValidation',
      'answerCitations',
      'answerExecutionClaims',
      'answerReview',
    ]) {
      expect(reads).not.toContain(key);
    }
  });

  it('never returns a reason whose source is the answer', () => {
    // Control: the whole record, folded as the answer layer folds it, does.
    const whole = assessLive({ sharedState: STATE }).reasons.map((r) => r.reason);
    expect(whole.some((reason) => sourceOf.get(reason) === 'answer')).toBe(true);

    const reasons = preAnswerReasons(preAnswerRecordOf(scopeOf(STATE), reads));
    expect(reasons.length).toBeGreaterThan(0);
    for (const { reason } of reasons) {
      expect(sourceOf.get(reason), reason).not.toBe('answer');
    }
  });

  it('keeps only the period rows of the findings ledger', () => {
    const period = { kind: 'period', turn: 1 };
    const record = preAnswerRecordOf(
      scopeOf({ findingsLedger: [{ kind: 'argument', turn: 1 }, period] }),
      ['findingsLedger'],
    );
    expect(record.findingsLedger).toEqual([period]);
  });
});
