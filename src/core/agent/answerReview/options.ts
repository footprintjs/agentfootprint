/**
 * answerReview/options — `.answerReview()`'s options checked at build, the
 * run's mode resolved at seed, and the committed record read back.
 *
 * Pattern: pure functions. A wrong option or a wrong mode throws (fail loud,
 *          never fall back); a record read back is copied field by field.
 * Role:    core/ layer. The builder calls `answerReviewArmOf`; seed calls
 *          `resolveAnswerReviewMode`; the answer layer's fold and every
 *          projection of its data call `answerReviewRecordOf`.
 * Emits:   N/A.
 */

import { knownReasons } from '../assessment/answerLayerOptions.js';
import { PRE_ANSWER_REASONS } from './reads.js';
import type {
  AnswerReviewArm,
  AnswerReviewContext,
  AnswerReviewMode,
  AnswerReviewOptions,
  AnswerReviewRecord,
  AnswerReviewSkip,
} from './types.js';

const MODES: readonly AnswerReviewMode[] = ['off', 'facts', 'facts-and-claims'];
const SKIPS: readonly AnswerReviewSkip[] = [
  'off',
  'denied',
  'stopped-early',
  'no-budget',
  'no-reasons',
  'not-selected',
  'too-large',
];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * `AgentBuilder.answerReview` — the arm for `options`, refused when the
 * builder already holds one (`current`): call it once, and use `choose` to
 * pick a mode per run.
 */
export function setAnswerReview(
  current: AnswerReviewArm | undefined,
  options: AnswerReviewOptions,
): AnswerReviewArm {
  if (current !== undefined) {
    throw new Error(
      'AgentBuilder.answerReview() is already configured on this builder. Call it once; ' +
        'use `choose` to pick a mode per run.',
    );
  }
  return answerReviewArmOf(options);
}

/**
 * Check `.answerReview()`'s options and freeze them into the arm. Throws a
 * `TypeError` naming the field on anything outside the declared shape.
 */
export function answerReviewArmOf(options: AnswerReviewOptions): AnswerReviewArm {
  if (!isRecord(options)) {
    throw new TypeError(
      ".answerReview(options): options must be an object, e.g. { show: 'facts' }.",
    );
  }
  for (const key of Object.keys(options)) {
    if (key !== 'show' && key !== 'choose' && key !== 'reasons') {
      throw new TypeError(
        `.answerReview(options): unknown option '${key}'. ` +
          "Allowed options are 'show', 'choose' and 'reasons'.",
      );
    }
  }
  const { show, choose, reasons } = options;
  if (show !== 'facts' && show !== 'facts-and-claims') {
    throw new TypeError(".answerReview(options): show must be 'facts' or 'facts-and-claims'.");
  }
  if (choose !== undefined && typeof choose !== 'function') {
    throw new TypeError('.answerReview(options): choose must be a function when given.');
  }
  const selected =
    reasons === undefined
      ? undefined
      : knownReasons(reasons, '.answerReview(options)', 'reasons', TypeError);
  if (selected !== undefined && selected.length === 0) {
    throw new TypeError(
      '.answerReview(options): reasons must name at least one reason; leave it out to count every reason.',
    );
  }
  // A kind the pre-answer fold never finds would make the review never fire —
  // refused at build, never a silent `not-selected` on every turn.
  selected?.forEach((reason, index) => {
    if (!PRE_ANSWER_REASONS.has(reason)) {
      throw new TypeError(
        `.answerReview(options): reasons[${index}] '${reason}' is not known before the answer ` +
          `exists, so the review could never show it. It can show: ${[...PRE_ANSWER_REASONS].join(
            ', ',
          )}.`,
      );
    }
  });
  return Object.freeze({
    show,
    ...(choose !== undefined && { choose }),
    ...(selected !== undefined && { reasons: selected }),
  });
}

/** The modes an arm enables: `'off'` and `'facts'` always; `'facts-and-claims'` under that `show`. */
function enabled(arm: AnswerReviewArm, mode: AnswerReviewMode): boolean {
  return mode !== 'facts-and-claims' || arm.show === 'facts-and-claims';
}

/**
 * This run's mode: `choose`'s answer when the arm has one, else `show`.
 * Throws when `choose` returns a value that is not one of the three names,
 * returns a promise, or names a mode `show` did not enable.
 */
export function resolveAnswerReviewMode(
  arm: AnswerReviewArm,
  context: AnswerReviewContext,
): AnswerReviewMode {
  if (arm.choose === undefined) return arm.show;
  const chosen: unknown = arm.choose(context);
  if (
    chosen !== null &&
    (typeof chosen === 'object' || typeof chosen === 'function') &&
    typeof (chosen as { then?: unknown }).then === 'function'
  ) {
    // Observe a rejected promise so the configuration error is the only failure.
    void Promise.resolve(chosen).catch(() => undefined);
    throw new TypeError(
      '.answerReview({ choose }): choose must return a mode synchronously, not a promise.',
    );
  }
  if (typeof chosen !== 'string' || !MODES.includes(chosen as AnswerReviewMode)) {
    throw new TypeError(
      `.answerReview({ choose }): choose returned ${JSON.stringify(chosen) ?? typeof chosen}; ` +
        "it must return 'off', 'facts' or 'facts-and-claims'.",
    );
  }
  const mode = chosen as AnswerReviewMode;
  if (!enabled(arm, mode)) {
    throw new TypeError(
      `.answerReview({ choose }): choose returned '${mode}', which show: '${arm.show}' does not ` +
        "enable. Use show: 'facts-and-claims' to allow it.",
    );
  }
  return mode;
}

/** Whether a committed value is a mode name. */
export function isAnswerReviewMode(value: unknown): value is AnswerReviewMode {
  return typeof value === 'string' && MODES.includes(value as AnswerReviewMode);
}

/**
 * The committed record read back — a fresh copy, field by field — or
 * `undefined` unless every field is in this version's vocabulary.
 */
export function answerReviewRecordOf(value: unknown): AnswerReviewRecord | undefined {
  if (!isRecord(value)) return undefined;
  const { mode, fired, reason, shownFacts, shownClaims } = value;
  if (!isAnswerReviewMode(mode) || typeof fired !== 'boolean') return undefined;
  if (reason !== undefined && !SKIPS.includes(reason as AnswerReviewSkip)) return undefined;
  const count = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
  if (!count(shownFacts) || !count(shownClaims)) return undefined;
  return {
    mode,
    fired,
    ...(reason !== undefined && { reason: reason as AnswerReviewSkip }),
    shownFacts,
    shownClaims,
  };
}
