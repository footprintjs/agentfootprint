/**
 * answerReview/types — the shapes of `.answerReview()`: its options, the arm
 * the builder resolves them to, and the committed record of each turn.
 *
 * Pattern: plain types (no runtime). The record holds names and counts only,
 *          never a fact's or a reading's text — the redaction law.
 * Role:    core/ layer, read by the builder, seed, the Route decider, the
 *          answer layer's fold and the projections of its data.
 * Emits:   N/A.
 */

import type { MemoryIdentity } from '../../../memory/identity/types.js';
import type { AssessmentReason } from '../assessment/types.js';

/** What a run shows the model before it answers. `'off'` shows nothing. */
export type AnswerReviewMode = 'off' | 'facts' | 'facts-and-claims';

/**
 * The widest mode the builder enables. `'facts-and-claims'` enables both
 * modes that show something and needs `.findings()`.
 */
export type AnswerReviewShow = 'facts' | 'facts-and-claims';

/** What `choose` is handed, once per run, in seed — the `RunConfigContext` shape. */
export interface AnswerReviewContext {
  /** The message this run was started with. */
  readonly message: string;
  /** The memory identity passed to `run({ identity })`, when there was one. */
  readonly identity?: MemoryIdentity;
  /** This run's id — the same one that stamps every typed event's `meta.runId`. */
  readonly runId: string;
}

/** Options for `.answerReview()`. */
export interface AnswerReviewOptions {
  /** The widest mode a run may use. Without `choose`, every run uses it. */
  readonly show: AnswerReviewShow;
  /**
   * Optional, per run: a SYNCHRONOUS resolver that picks this run's mode. It
   * runs once, in seed, and the chosen mode is committed as a string. A
   * returned value that is not one of the three names, or a mode `show` did
   * not enable, throws at seed — never a silent fallback.
   */
  readonly choose?: (context: AnswerReviewContext) => AnswerReviewMode;
  /**
   * Optional: the reason kinds the review steps in for. Only these count —
   * the review fires when the record holds at least one of them, and shows
   * only those. A run whose record holds reasons of other kinds alone is
   * recorded as `not-selected` and no call is made. Absent: every reason the
   * pre-answer fold finds counts. A non-empty list, checked at build: each
   * name must be a kind the pre-answer fold can find (`reads.ts` ·
   * `PRE_ANSWER_REASONS`) — results cut, unread or dropped, calls not
   * completed, declared coverage and absence, emptiness, and the period
   * verdicts, and an incomplete record of calls or limits. A reason that exists only once the answer does (an unsupported
   * value, a conflict between sources) is refused, never a silent
   * `not-selected`.
   *
   * @example `reasons: ['result-cut', 'placed-unread']` — step in only when a
   * result was cut, or was placed where the model could read it and it did not.
   */
  readonly reasons?: readonly AssessmentReason[];
}

/** The builder's resolved arm — the options, checked and frozen. @internal */
export interface AnswerReviewArm {
  readonly show: AnswerReviewShow;
  readonly choose?: (context: AnswerReviewContext) => AnswerReviewMode;
  readonly reasons?: readonly AssessmentReason[];
}

/**
 * Why the review did not fire on a turn's delivered answer:
 *
 * - `off` — the run's mode is `'off'`;
 * - `denied` — the output chain withheld the answer, so it is not re-asked;
 * - `stopped-early` — a limit cut the draft short (`maxIterations` or
 *   `costBudget` ended the loop while the model still asked for tools, or the
 *   turn already spent its wrap-up), so no re-ask is allowed;
 * - `no-budget` — the draft was a natural final answer, but no budget is left
 *   for one more call: the iteration budget is used up, or a halting
 *   `costBudget` was hit;
 * - `no-reasons` — the pre-answer fold found nothing to show, so nothing was
 *   shown and no call was made;
 * - `not-selected` — the fold found reasons, but none of the kinds the
 *   `reasons` option selects, so nothing was shown and no call was made;
 * - `too-large` — the carrier, with the quoted draft, would exceed the
 *   request-only ceiling, so nothing was shown.
 */
export type AnswerReviewSkip =
  | 'off'
  | 'denied'
  | 'stopped-early'
  | 'no-budget'
  | 'no-reasons'
  | 'not-selected'
  | 'too-large';

/**
 * `AgentState.answerReview` — one turn's review, as names and counts.
 * Committed by the Route decider; read by the answer layer's fold under the
 * arm, which copies it onto the standing as `review`.
 */
export interface AnswerReviewRecord {
  /** The mode this run used. */
  readonly mode: AnswerReviewMode;
  /** Whether the review re-asked the model this turn. */
  readonly fired: boolean;
  /** Present when it did not fire: why. */
  readonly reason?: AnswerReviewSkip;
  /** How many recorded facts (the pre-answer fold's reasons) the review showed. */
  readonly shownFacts: number;
  /** How many of the model's own readings it showed (`'facts-and-claims'` only). */
  readonly shownClaims: number;
}
