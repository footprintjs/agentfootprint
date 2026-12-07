/**
 * Unit tests — `answerReview/reads.ts`: every kind in `PRE_ANSWER_REASONS` is
 * PRODUCED by the pre-answer fold (`fold.ts`). Each kind has one hand-built
 * committed record that holds only `PRE_ANSWER_KEYS`; the record goes through
 * `preAnswerRecordOf` (the findings-ledger cut) and `preAnswerReasons` (the
 * answer layer's own fold), and the kind must come out. A guard pins the
 * table to the set, so a kind added without a record fails here.
 */

import type { TypedScope } from 'footprintjs';
import { describe, expect, it } from 'vitest';

import type { AssessmentReason } from '../assessment/types.js';
import type { AgentState } from '../types.js';
import { preAnswerReasons, preAnswerRecordOf } from './fold.js';
import { PRE_ANSWER_KEYS, PRE_ANSWER_REASONS } from './reads.js';

type Row = Readonly<Record<string, unknown>>;

/** One call of turn 2; its result is the last history message. */
const CALL = { toolCallId: 'current', toolName: 'lookup', iteration: 1, turn: 2 };
const KEY = [1, 0, 0, 0, 0];
const REF = 'art_0123456789012345678901';
const PERSON = { role: 'user', content: 'Read the current index.' };
const PROPOSAL = {
  role: 'assistant',
  content: '',
  toolCalls: [{ id: CALL.toolCallId, name: CALL.toolName, args: { window: '4h' } }],
};
const RESULT = {
  role: 'tool',
  toolCallId: CALL.toolCallId,
  toolName: CALL.toolName,
  content: '{"data":1}',
  toolResultExecution: 'returned',
};
const EARLIER = [
  { role: 'user', content: 'Read the earlier index.' },
  { ...PROPOSAL, toolCalls: [{ id: 'earlier', name: CALL.toolName, args: { window: '2h' } }] },
  { ...RESULT, toolCallId: 'earlier' },
];

/** A committed record of turn 2: the person's message, one call, its result. */
function recordOf(result: Row = {}, state: Row = {}, before: readonly Row[] = []): Row {
  return {
    turnNumber: CALL.turn,
    history: [...before, PERSON, PROPOSAL, { ...RESULT, ...result }],
    ...state,
  };
}

const ledger = (...rows: Row[]): Row => ({
  findingsLedger: rows.map((row) => ({ ...CALL, ...row })),
});
const period = (verdict: string, extra: Row = {}): Row =>
  ledger({ kind: 'period', verdict, ...extra });
const limit = (row: Row): Row => ({ libraryResultLimits: [{ ...CALL, ...row }] });
const coverage = (kind: 'ledger' | 'absence', extra: Row = {}): Row => ({
  coverageDeclared: [{ ...CALL, kind, checked: ['public rows'], ...extra }],
});
/** The call's settlement, keyed by its occurrence — the settled-record shape. */
const settled = (fact: Row, state: Row = {}): Row => ({
  ...state,
  settledToolCalls: [{ callOccurrenceKey: KEY, ...fact }],
  settledToolCallsComplete: true,
});
const native = { execution: 'returned', delivery: 'native' };

/** One committed record per kind, holding only the pre-answer keys. */
const RECORDS: Readonly<Record<string, Row>> = {
  'call-not-completed': recordOf({ toolResultExecution: 'not-entered', outcome: 'refused' }),
  'result-withheld': recordOf({ toolResultDisposition: 'withheld', content: 'Unavailable.' }),
  'result-cut': recordOf(
    {},
    settled(
      native,
      limit({
        callOccurrenceKey: KEY,
        kind: 'result-cut',
        keptChars: 10,
        maxChars: 100,
        totalChars: 300,
      }),
    ),
  ),
  'placed-unread': recordOf(
    {},
    settled(native, limit({ callOccurrenceKey: KEY, kind: 'placed-unread', ref: REF })),
  ),
  'times-without-zone': recordOf(
    {},
    settled(
      native,
      limit({ callOccurrenceKey: KEY, kind: 'times-without-zone', naiveCount: 1, ref: REF }),
    ),
  ),
  'result-dropped-from-window': recordOf(
    {},
    settled(
      native,
      limit({
        callOccurrenceKey: KEY,
        kind: 'result-dropped-from-window',
        strategy: 'sliding-window',
      }),
    ),
  ),
  'work-not-finished': recordOf({ reportedStatus: 'pending' }),
  'coverage-gap': recordOf({}, coverage('ledger', { notChecked: ['late arrivals'] })),
  'declared-absent': recordOf({}, coverage('absence')),
  'empty-undeclared': recordOf({ content: '[]' }),
  'period-not-held': recordOf({}, period('not-held')),
  'period-partly-held': recordOf({}, period('partly-held')),
  'period-unknown': recordOf({}, period('unknown')),
  'period-undeclared': recordOf({}, period('undeclared')),
  'period-differs-from-asked': recordOf(
    {},
    period('covered', { differs: { missing: [], extra: [] } }),
  ),
  'period-beyond-retention': recordOf({}, period('covered', { beyondRetention: true })),
  // The record of result limits is not complete, so a check cannot reach a verdict.
  'check-unreachable': recordOf({}, { libraryResultLimitsIncomplete: true }),
};

const scopeOf = (state: Row) =>
  ({ $getValue: (key: string) => state[key] } as unknown as TypedScope<AgentState>);

/** The pre-answer fold as the review runs it: the cut, then the answer layer's fold. */
const foldedKinds = (state: Row): readonly AssessmentReason[] =>
  preAnswerReasons(preAnswerRecordOf(scopeOf(state), [...PRE_ANSWER_KEYS])).map((r) => r.reason);

describe('PRE_ANSWER_REASONS — every kind is produced by the pre-answer fold', () => {
  it('has one record per kind in the set, and none beyond it', () => {
    expect(new Set(Object.keys(RECORDS))).toEqual(new Set<string>(PRE_ANSWER_REASONS));
  });

  it.each(Object.entries(RECORDS))('%s', (kind, state) => {
    for (const key of Object.keys(state)) {
      expect(PRE_ANSWER_KEYS as ReadonlySet<string>, key).toContain(key);
    }
    expect(foldedKinds(state)).toContain(kind);
  });
});

describe('the cut — only period rows of the findings ledger reach the fold', () => {
  it.each<[AssessmentReason, Row, readonly Row[]]>([
    [
      'sources-conflict',
      ledger({
        kind: 'conflict',
        key: 'total',
        witnesses: ['earlier', CALL.toolCallId].map((toolCallId) => ({
          toolCallId,
          subject: { kind: 'index', id: 'fixture' },
          predicate: 'total',
        })),
      }),
      EARLIER,
    ],
    [
      'period-beyond-retention',
      ledger({ kind: 'call-window', how: 'refused', refused: 'beyond-retention' }),
      [],
    ],
  ])('a non-period row that gives %s on the whole record gives nothing', (kind, rows, before) => {
    const state = recordOf({}, rows, before);
    // Control: the answer layer's fold over the uncut record finds the kind.
    expect(preAnswerReasons(state).map((r) => r.reason)).toContain(kind);
    expect(foldedKinds(state)).not.toContain(kind);
  });
});
