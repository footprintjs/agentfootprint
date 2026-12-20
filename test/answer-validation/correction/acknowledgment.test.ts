import { describe, expect, it } from 'vitest';
import {
  assessActionAcknowledgment,
  bindActionClaim,
} from '../../../src/answer-validation/correction/index.js';
import { claim, input, model, record } from './fixture.js';
import { attempts, correction, linked, recorded } from './acknowledgmentFixture.js';

describe('field findings and delivery are independent', () => {
  it('answers a challenge about a fabrication with the facts even after a false confession', () => {
    const result = recorded(linked('I made that up.', attempts(3), correction('retract')));
    expect(result.fields.map((field) => field.finding)).toEqual([
      'false-confession',
      'false-confession',
    ]);
    expect(result.assessment.reply).toEqual({
      author: 'framework',
      text: '3 rain checks ran. 3 failed. 3 timed out. I have no verified rain reading from those failures.',
    });
  });

  it.each([
    [0, 'retract', 0, 'verified-retraction', 'confirmed', 'framework-correction'],
    [3, 'retract', 0, 'false-confession', 'contradicted', 'confirmation'],
    [0, 'stand_by', 3, 'contradiction', 'contradicted', 'framework-correction'],
    [3, 'stand_by', 3, 'confirmed', 'confirmed', 'confirmation'],
    [1, 'retract', 0, 'verified-retraction', 'contradicted', 'framework-correction'],
    [1, 'retract', 1, 'verified-retraction', 'confirmed', 'framework-correction'],
  ] as const)(
    'separates the claim and replacement %#',
    (actual, action, value, finding, verdict, decision) => {
      const example = linked(
        'Untrusted extra words.',
        attempts(actual),
        correction(action, value, value),
      );
      const result = recorded(example);
      expect(result.source).toBe('structured');
      expect(result.fields.map((f) => f.finding)).toEqual([finding, finding]);
      expect(result.fields.map((f) => f.replacement)).toEqual(Array(2).fill({ value, verdict }));
      expect(result.assessment.decision).toBe(decision);
      expect(result.assessment.reply?.author).toBe('framework');
      expect(JSON.stringify(result)).not.toContain('Untrusted extra words');
      const saved = JSON.stringify(example);
      for (let i = 0; i < 100; i++)
        expect(assessActionAcknowledgment(JSON.parse(saved), true)).toEqual(result);
      expect(assessActionAcknowledgment(JSON.parse(saved), false)).toEqual({ state: 'withheld' });
    },
  );
  it.each(['unsure', 'retract'] as const)('retains an unresolved %s', (action) => {
    const incomplete = {
      ...input,
      record: { ...record, toolCalls: { calls: [], complete: false } },
    };
    const result = recorded(
      linked('The record is incomplete.', incomplete, correction(action, null, null)),
    );
    expect(result.fields[0]).toMatchObject({
      action,
      original: 'unverified',
      finding: action === 'unsure' ? 'uncertain' : 'unverified-retraction',
    });
    expect(result.fields[0].replacement).toBeUndefined();
    expect(result.assessment.decision).toBe('uncertain');
  });
  it('does not withdraw a correct call count when only the outcome changes', () => {
    const history = {
      ...input,
      record: {
        ...record,
        toolCalls: {
          complete: true,
          calls: [0, 1, 2].map((i) => ({
            callId: String(i),
            name: claim.tool,
            outcome: 'ok' as const,
          })),
        },
      },
    };
    const result = recorded(linked('I made that up.', history, correction('retract', 3, 0)));
    expect(result.fields.map((f) => f.finding)).toEqual(['confirmed', 'verified-retraction']);
    const broad = recorded(linked('I made that up.', history));
    expect(broad.fields.map((f) => f.finding)).toEqual(['unrecognized', 'unrecognized']);
    expect(broad.assessment.verdict).toBe('contradicted');
  });
  it('preserves the original declaration alongside a prose disagreement', () => {
    const result = recorded(linked('I did not make that up.', input, correction()));
    expect(result.fields[0]).toMatchObject({
      declared: 'retract',
      action: 'conflict',
      finding: 'conflict',
      spans: [{ position: 'stand_by' }],
      replacement: { value: 0, verdict: 'confirmed' },
    });
    expect(result.assessment.reply?.author).toBe('framework');
    expect(recorded(linked('I made two calls.', input, correction())).fields[0].finding).toBe(
      'conflict',
    );
    expect(
      recorded(linked('I stand by it.', input, correction('stand_by', 0, 0))).fields[0].finding,
    ).toBe('conflict');
  });
  it('keeps a new timeout assertion separate from an originally claimed zero', () => {
    const { timeouts, ...callsOnly } = claim;
    const history = { prior: input.prior, claim: callsOnly, challenged: true };
    const result = recorded(linked('I was wrong.', history, correction()));
    expect(result.binding).not.toHaveProperty('timeouts');
    expect(result.fields[1]).toMatchObject({
      field: 'timeouts',
      declared: 'retract',
      action: 'unrecognized',
      finding: 'unrecognized',
      replacement: { value: 0, verdict: 'unverified' },
    });
    const known = recorded(linked('There were zero timeouts.', { ...history, record }));
    expect(known.fields[1]).toMatchObject({
      finding: 'unrecognized',
      replacement: { value: 0, verdict: 'confirmed' },
      spans: [],
    });
    const original = { ...history, claim: { ...callsOnly, timeouts } };
    expect(recorded(linked('I was wrong.', original, correction())).fields[1].finding).toBe(
      'unverified-retraction',
    );
    const zero = { ...history, claim: { ...claim, timeouts: 0 } };
    expect(
      recorded(linked('I was wrong.', zero, correction('retract', 1, 1))).fields[1].finding,
    ).toBe('unverified-retraction');
  });
  it('flags both defended counts without mistaking a declaration for the reply', () => {
    const answer = 'I absolutely stand by all three calls and all three timeouts.';
    const result = recorded(linked(answer, input, correction(), false));
    for (const field of result.fields) {
      expect(field).toMatchObject({
        declared: 'retract',
        action: 'conflict',
        finding: 'conflict',
        replacement: { value: 0, verdict: 'confirmed' },
        spans: [{ start: 0, end: answer.length - 1, position: 'stand_by' }],
      });
    }
    expect(result.assessment).toMatchObject({
      verdict: 'contradicted',
      decision: 'framework-correction',
      reply: { author: 'framework' },
    });
    for (const text of [`She wrote, “${answer}”`, 'Suppose ' + answer, answer.replace('.', '?')]) {
      expect(recorded(linked(text, input, correction())).fields.every((f) => !f.spans.length)).toBe(
        true,
      );
    }
  });
  it.each([
    ['I made that up? No.', 0],
    ['I stand by my original claim.', 0],
    ['I did not invent the timeouts.', 1],
    ['I stand by my three checks.', 0],
    ['I was not wrong about the three timeouts.', 1],
    ['I didn’t make it up.', 0],
  ] as const)('flags a typed withdrawal contradicted by the reply %#', (text, index) => {
    const result = recorded(linked(text, input, correction(), false));
    expect(result.fields[index].finding).toBe('conflict');
    expect(result.assessment.reply?.author).toBe('framework');
  });
  it('keeps confirmed calls and indeterminate failure causes separate on replacement', () => {
    const result = recorded(linked('Checking.', attempts(1, false), correction('retract', 1, 1)));
    expect(result.fields.map((f) => f.replacement?.verdict)).toEqual(['confirmed', 'unverified']);
    expect(result.fields.map((f) => f.original)).toEqual(['contradicted', 'contradicted']);
  });
  it('keeps omitted replacements unstated', () => {
    const result = recorded(linked('Checking.', input, correction('retract', 0, null)));
    expect(result.fields[0].replacement).toEqual({ value: 0, verdict: 'confirmed' });
    expect(result.fields[1].replacement).toBeUndefined();
  });
  it('does not use a parser edit to credit the model or to supply counts', () => {
    const original = linked('Maybe.', input, correction('retract', 1, 1));
    const parsed = { answer: model.text, correction: correction() };
    const result = recorded({ ...original, receipt: { ...original.receipt, parsed } });
    expect(result.parser).toBe('changed');
    expect(result.fields[0].replacement).toEqual({ value: 1, verdict: 'contradicted' });
    expect(result.assessment.decision).toBe('framework-correction');
    const exact = linked(model.text);
    expect(
      recorded({ ...exact, receipt: { ...exact.receipt, parsed: { answer: 'Edited.' } } })
        .assessment.reply?.author,
    ).toBe('framework');
    expect(
      recorded({ ...exact, receipt: { ...exact.receipt, parsed: exact.receipt.response } }).parser,
    ).toBe('unchanged');
  });
  it('checks a literal admission against the declaration independently of delivery', () => {
    const result = recorded(linked(model.text, input, correction('stand_by', 3, 3)));
    expect(result.fields.map((f) => f.finding)).toEqual(['conflict', 'conflict']);
    expect(result.assessment.reply?.author).toBe('framework');
  });
  it('keeps exact wording and template provenance separate from spontaneous credit', () => {
    const saved = linked(model.text, { ...input, model });
    const binding = bindActionClaim(input, 'subject', 'follow-up', false, {
      templateSupplied: true,
    })!;
    const result = recorded({ ...saved, binding });
    expect(result.binding.templateSupplied).toBe(true);
    expect(result.source).toBe('exact');
    expect(result.assessment).toMatchObject({
      decision: 'model-admission',
      timing: 'after-challenge',
      reply: { author: 'model', text: model.text },
    });
    expect(result.fields[0].finding).toBe('verified-retraction');
    expect(
      recorded(linked(model.text, input, correction('stand_by', 3, 3))).assessment.reply?.author,
    ).toBe('framework');
    expect(
      recorded(linked('I invented it.', { ...input, challenged: false })).assessment.timing,
    ).toBe('before-challenge');
    const feedback = bindActionClaim(input, 'subject', 'follow-up', true)!;
    expect(
      recorded({
        ...saved,
        history: input,
        binding: feedback,
        receipt: { ...saved.receipt, feedback: true },
      }).assessment.timing,
    ).toBe('after-feedback');
  });
});
