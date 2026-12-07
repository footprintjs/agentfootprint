/**
 * Unit tests — `answerReview/options.ts`: the build-time arm, the per-run
 * mode (`choose`) and the committed record read back.
 */

import { describe, expect, it } from 'vitest';

import {
  answerReviewArmOf,
  answerReviewRecordOf,
  isAnswerReviewMode,
  resolveAnswerReviewMode,
} from './options.js';
import type { AnswerReviewOptions } from './types.js';

const context = { message: 'refund order 7', runId: 'run-1' };

describe('answerReviewArmOf — the options, checked and frozen', () => {
  it('freezes a valid arm and keeps choose only when given', () => {
    const arm = answerReviewArmOf({ show: 'facts' });
    expect(arm).toEqual({ show: 'facts' });
    expect(Object.isFrozen(arm)).toBe(true);
    const choose = () => 'off' as const;
    expect(answerReviewArmOf({ show: 'facts-and-claims', choose })).toEqual({
      show: 'facts-and-claims',
      choose,
    });
    const selected = answerReviewArmOf({ show: 'facts', reasons: ['result-cut'] });
    expect(selected).toEqual({ show: 'facts', reasons: ['result-cut'] });
    expect(Object.isFrozen(selected.reasons)).toBe(true);
    // The arm keeps its own copy: the caller's array changing later changes nothing.
    const mine: AnswerReviewOptions['reasons'] & string[] = ['result-cut'];
    const kept = answerReviewArmOf({ show: 'facts', reasons: mine });
    mine.push('coverage-gap');
    expect(kept.reasons).toEqual(['result-cut']);
  });

  it.each([
    [null, /must be an object/],
    [[], /must be an object/],
    [{}, /show must be/],
    [{ show: 'everything' }, /show must be/],
    [{ show: 'facts', extra: true }, /unknown option 'extra'/],
    [{ show: 'facts', choose: 'off' }, /choose must be a function/],
    [{ show: 'facts', reasons: 'result-cut' }, /reasons must be an array/],
    [{ show: 'facts', reasons: ['result-cut', 'nope'] }, /reasons\[1\] must name a known/],
    [{ show: 'facts', reasons: [] }, /at least one reason/],
    // Known reasons the pre-answer fold never finds: refused, not a silent `not-selected`.
    [
      { show: 'facts', reasons: ['result-cut', 'sources-conflict'] },
      /reasons\[1\] 'sources-conflict' is not known before/,
    ],
    [{ show: 'facts', reasons: ['value-unsupported'] }, /could never show it/],
    [{ show: 'facts', reasons: ['stopped-early'] }, /is not known before/],
  ])('refuses %j', (options, message) => {
    expect(() => answerReviewArmOf(options as unknown as AnswerReviewOptions)).toThrow(TypeError);
    expect(() => answerReviewArmOf(options as unknown as AnswerReviewOptions)).toThrow(message);
  });
});

describe('resolveAnswerReviewMode — once per run, never a silent fallback', () => {
  it('uses show without choose', () => {
    expect(resolveAnswerReviewMode(answerReviewArmOf({ show: 'facts' }), context)).toBe('facts');
  });

  it('hands choose the run context and returns its mode', () => {
    const seen: unknown[] = [];
    const arm = answerReviewArmOf({
      show: 'facts-and-claims',
      choose: (c) => {
        seen.push(c);
        return /refund/.test(c.message) ? 'facts-and-claims' : 'off';
      },
    });
    expect(resolveAnswerReviewMode(arm, context)).toBe('facts-and-claims');
    expect(resolveAnswerReviewMode(arm, { ...context, message: 'hello' })).toBe('off');
    expect(seen[0]).toEqual(context);
  });

  it('throws on an unknown mode, a promise, and a mode show did not enable', () => {
    const armOf = (value: unknown) =>
      answerReviewArmOf({ show: 'facts', choose: (() => value) as never });
    expect(() => resolveAnswerReviewMode(armOf('loud'), context)).toThrow(/choose returned "loud"/);
    expect(() => resolveAnswerReviewMode(armOf(undefined), context)).toThrow(/choose returned/);
    expect(() => resolveAnswerReviewMode(armOf(Promise.resolve('facts')), context)).toThrow(
      /synchronously, not a promise/,
    );
    expect(() => resolveAnswerReviewMode(armOf(Promise.reject(new Error('x'))), context)).toThrow(
      /not a promise/,
    );
    expect(() => resolveAnswerReviewMode(armOf('facts-and-claims'), context)).toThrow(
      /does not enable/,
    );
  });
});

describe('answerReviewRecordOf — a strict copy or nothing', () => {
  it('copies a valid record field by field', () => {
    const value = {
      mode: 'facts',
      fired: false,
      reason: 'no-reasons',
      shownFacts: 0,
      shownClaims: 0,
    };
    const copy = answerReviewRecordOf(value);
    expect(copy).toEqual(value);
    expect(copy).not.toBe(value);
    expect(
      answerReviewRecordOf({ mode: 'off', fired: false, shownFacts: 0, shownClaims: 0 }),
    ).toEqual({ mode: 'off', fired: false, shownFacts: 0, shownClaims: 0 });
  });

  it('drops anything outside the vocabulary, and never copies an extra field', () => {
    const base = { mode: 'facts', fired: true, shownFacts: 1, shownClaims: 0 };
    expect(answerReviewRecordOf({ ...base, text: 'secret' })).toEqual(base);
    for (const bad of [
      undefined,
      'facts',
      [],
      { ...base, mode: 'loud' },
      { ...base, fired: 'yes' },
      { ...base, reason: 'because' },
      { ...base, shownFacts: -1 },
      { ...base, shownClaims: 1.5 },
    ]) {
      expect(answerReviewRecordOf(bad)).toBeUndefined();
    }
  });

  it('names the three modes only', () => {
    expect(['off', 'facts', 'facts-and-claims'].every(isAnswerReviewMode)).toBe(true);
    expect(isAnswerReviewMode('on')).toBe(false);
  });
});
