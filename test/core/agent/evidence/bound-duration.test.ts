import { expect, it } from 'vitest';
import { evidenceFromHistory } from '../../../../src/core/agent/evidence/evidenceIndex.js';
import { readAnswer } from '../../../../src/core/agent/evidence/extract.js';
import * as figures from '../../../../src/core/agent/evidence/figures.js';
import { resolveEvidenceGate } from '../../../../src/core/agent/evidence/gate.js';
import {
  answerEvidenceJudge,
  noteAnswerEvidence,
  takeAnswerEvidence,
} from '../../../../src/core/agent/stages/answerEvidence.js';

const gate = resolveEvidenceGate({ minDigits: 2 });
const durationOf = (text: string) => {
  const start = text.indexOf('24');
  return { start, end: start + 2 };
};
function setup(typed = false, code: 'check' | 'match' = 'check') {
  const scope = { turnNumber: 1 } as Parameters<typeof answerEvidenceJudge>[0];
  const { judge } = answerEvidenceJudge(scope, {
    evidence: evidenceFromHistory([]),
    exempt: new Set(),
    history: [],
    gate: resolveEvidenceGate({ minDigits: 2, figures: true, code }),
    figures,
    ...(typed && { typedAnswer: true }),
  });
  return { scope, judge };
}

it('leaves the same duration unbound by default and still checks nearby measurements', () => {
  const text = '📆 Read 24 hours with 7 ms latency.';
  const { judge } = setup();
  expect(judge(text, 'read').verdict.unsupported.map((v) => v.value)).toEqual(['24', '7']);
  expect(judge(text, 'read', durationOf(text)).verdict.unsupported).toEqual([
    { value: '7', shape: 'figure' },
  ]);
});

it('omits only the duration before deduplication and keeps the real measurement span', () => {
  const text = '📆 Read 24 hours at 24 ms.';
  const result = readAnswer(text, gate, { captureSpans: true, duration: durationOf(text) });
  expect(result.candidates.map((c) => c.value)).toEqual(['24']);
  const start = text.lastIndexOf('24');
  expect(result.candidateSpans).toEqual([[start, start + 2]]);
});

it.each(['124 hours', '24h', 'x24y', '24.21 ms'])('does not drop a partial match in %s', (text) => {
  const { judge } = setup();
  const original = judge(text, 'read').verdict;
  expect(original.unsupported).toHaveLength(1);
  expect(judge(text, 'read', durationOf(text)).verdict).toEqual(original);
});

it('reuses the exact typed binding for identical delivery only', () => {
  const text = '{"duration":"24 hours","metric2026":"ok"}';
  const { judge, scope } = setup(true);
  const checked = judge(text, 'read', durationOf(text));
  expect(checked.verdict.unsupported).toEqual([]);
  noteAnswerEvidence(scope, judge, checked, 'read', false);
  const recheck = takeAnswerEvidence(scope)!;
  expect(recheck(text).unsupported).toBe(0);
  expect(recheck('{"quantity":"24 items","metric2026":"ok"}').unsupported).toBe(1);
  expect(recheck(text).unsupported).toBe(0);
});

it('keeps repeated typed numbers and raw JSON precision', () => {
  const text = '{"interval":"24 hours","other":[24,9007199254740993]}';
  const { judge } = setup(true);
  expect(judge(text, 'read', durationOf(text)).verdict.unsupported.map((v) => v.value)).toEqual([
    '24',
    '9007199254740993',
  ]);
});

it('locates a duration past JSON escapes without inventing source positions', () => {
  const text = String.raw`{"claim":"\u0041\n\"reading\" for 24 hours at 27 ms"}`;
  const result = readAnswer(text, gate, { captureSpans: true, duration: durationOf(text) });
  expect(result.candidates.map((c) => c.value)).toEqual(['27']);
  expect(result.candidateSpans).toEqual([undefined]);
});

it('respects the same prose binding under the optional script check', () => {
  const text = 'Read 24 hours.';
  const { judge } = setup(false, 'match');
  expect(judge(text, 'read', durationOf(text)).verdict.unsupported).toEqual([]);
});

it('charges the original lexical budget even for the bound numeral', () => {
  const text = '24 hours ' + 'x '.repeat(19998) + '7777';
  expect(readAnswer(text, gate, { duration: durationOf(text) })).toEqual({
    candidates: [],
    unread: 1,
  });
});
