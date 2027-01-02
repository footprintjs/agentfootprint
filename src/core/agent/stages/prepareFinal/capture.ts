import { captureTerminal } from '../../../outerRun.js';
import type { TypedScope } from 'footprintjs';
import { emitTurnEnd, typedEmit } from '../../../../recorders/core/typedEmit.js';
import { deliveredNegativesOf } from '../../negativeClaims/delivery.js';
import type { AnswerAssessmentData } from '../../assessment/compose.js';
import type { AnswerCoverage } from '../../../../semantics/coverage/index.js';
import type { AgentState } from '../../types.js';
import { modelTurnMessages } from '../../assistantReplay.js';
import { scriptRowsOfTurn } from '../../scripts/rows.js';
import {
  scriptsBlock,
  scriptsBlockAfter,
  scriptsOfAnswer,
  turnEndScriptsOf,
  type AttachmentBoundary,
} from '../../scripts/attachment.js';
import type { ResolvedScriptTravel, ScriptRow, TurnEndScripts } from '../../scripts/types.js';
import type { FinalTurn } from '../finalStageContract.js';
import { capturedAnswerOf, emitCapturedAnswer } from './capturedAnswer.js';
import type { StandingLineEvidence } from './standing.js';

export type FinalStage = (scope: TypedScope<AgentState>) => void | Promise<void>;

/**
 * The stage body, with the answer passed IN.
 *
 * One body, several entry points. The answer is a parameter rather than a
 * read of `scope.llmLatestContent` because `.limitsTravelWithTheAnswer()`
 * composes a different one — and everything filed here (`finalContent`,
 * `newMessages`, which memory persists, and `turn_end.finalContent`) must
 * agree about what the answer WAS. Note that `llmLatestContent` itself is a
 * READ-ONLY input to this branch subflow, so there is no version of this
 * where the composed answer is written back over it: the capture is the only
 * place all four readers meet.
 *
 * `answerCoverage` is a typed answer's limits
 * (`prepareFinalWithLimitsAsDataStage`), already detached: projected onto
 * `turn_end` beside the answer, never into it. `answerAssessment` is the
 * answer layer's standing as data (honesty layer 4), already detached:
 * projected onto `turn_end` the same way.
 */
/**
 * The scopes whose capture records an answer the evidence rails REFUSED
 * (`withRailsRefusal`). Keyed by the stage's own scope object — the
 * per-invocation channel `interrupt()` uses — so the capture learns it
 * without a second state read and every other turn's payload keeps its bytes.
 */
const RAILS_REFUSED = new WeakSet<object>();

/**
 * `.scriptTravelsWithTheAnswer()` — what travels with THIS capture, read once
 * by `withScripts` from the turn's `script` rows and keyed by the stage's own
 * scope (the `RAILS_REFUSED` channel). The data rides `turn_end.scripts`; the
 * text is composed by the one composer, behind the rendering boundary the
 * text before it leaves (`boundary`, set when the composer asks — what the
 * data records). A typed answer gets the data only, its bytes never edited.
 * Absent → every capture keeps its bytes.
 */
interface AttachedScripts {
  readonly attached: TurnEndScripts & { readonly overSize: readonly ScriptRow[] };
  readonly typed: boolean;
  boundary?: AttachmentBoundary;
}
const SCRIPTS = new WeakMap<object, AttachedScripts>();

/**
 * The script block a prose composition appends — `''` without the arm, on a
 * typed answer, or when nothing travels; otherwise the composer's callback,
 * handed the exact text the block follows.
 */
export function scriptTextOf(scope: object): '' | ((before: string) => string) {
  const entry = SCRIPTS.get(scope);
  if (entry === undefined || entry.typed || scriptsBlock(entry.attached) === '') return '';
  return (before) => {
    const { text, boundary } = scriptsBlockAfter(entry.attached, before);
    entry.boundary = boundary;
    return text;
  };
}

export const ORDINARY: FinalTurn = { releaseTokens: false, asksOrigin: false };
export const captureTurnPayload = (
  scope: TypedScope<AgentState>,
  answer: string,
  commitValidated = false,
  answerCoverage?: AnswerCoverage,
  answerAssessment?: AnswerAssessmentData,
  turn: FinalTurn = ORDINARY,
  standing?: StandingLineEvidence,
  original: string | null = answer,
): void => {
  const iteration = scope.iteration;
  const delivered = capturedAnswerOf(scope, answer, turn.stateProvenWindow === true);
  scope.finalContent = delivered;
  scope.newMessages = modelTurnMessages(scope, turn.asksOrigin);

  if (commitValidated) {
    scope.answerValidationCommitted = true;
  }
  const refused = RAILS_REFUSED.has(scope);
  if ((commitValidated || turn.releaseTokens) && !refused)
    emitCapturedAnswer(scope, iteration, delivered);

  typedEmit(scope, 'agentfootprint.agent.iteration_end', {
    turnIndex: 0,
    iterIndex: iteration,
    toolCallCount: 0,
  });
  // 9.56.0 — a turn a LIMIT cut short says so ON `turn_end`, the event a
  // consumer already reads to render an outcome. Without it, `finalContent`
  // alone cannot tell a finished answer from the fragment a loop stopped in
  // the middle of, which is how a half-sentence ends up under a green tick.
  // Value-conditional and projected (never the whole committed record): a turn
  // that finished normally emits the exact payload it always did.
  const cut = scope.stoppedEarly;
  if (!refused && (!cut || cut.wrappedUp === true)) captureTerminal(scope, delivered, original);
  const attached = SCRIPTS.get(scope);
  const negatives = deliveredNegativesOf(scope, commitValidated);
  emitTurnEnd(scope, {
    turnIndex: 0,
    finalContent: scope.finalContent,
    totalInputTokens: scope.totalInputTokens,
    totalOutputTokens: scope.totalOutputTokens,
    iterationCount: iteration,
    durationMs: Date.now() - scope.turnStartMs,
    ...(cut !== undefined && {
      stoppedEarly: {
        reason: cut.reason,
        iteration: cut.iteration,
        pendingToolCalls: cut.pendingToolCalls,
        ...(cut.wrappedUp === true && { wrappedUp: true as const }),
      },
    }),
    // A typed answer's limits, beside it — the same value-conditional grammar:
    // a turn with nothing to carry emits the exact payload it always did.
    ...(answerCoverage !== undefined && { answerCoverage }),
    ...(negatives !== undefined && { answerNegatives: negatives }),
    // The answer layer's standing (honesty layer 4) — only on an agent that
    // armed it; every other turn emits the exact payload it always did.
    ...(answerAssessment !== undefined && { answerAssessment }),
    ...standing,
    // The scripts the library attached (`.scriptTravelsWithTheAnswer()`) —
    // on every answer under the arm, a typed one included; absent otherwise.
    ...(attached !== undefined && {
      scripts: turnEndScriptsOf(attached.attached, attached.boundary),
    }),
    // A refused answer rides for the record, flagged so no consumer shows it.
    ...(refused && { refused: { by: 'evidence-rails' as const } }),
  });
};

/**
 * Evidence rails (9.35.0) without answer validation: an answer the rails
 * REFUSED is captured for the record — `turn_end` carries it flagged
 * `refused: { by: 'evidence-rails' }`, because the answer account explains the
 * refusal from it — and then ends the branch: not written to memory, not
 * handed back as the chart's result. The chart ends with NO answer and the
 * verdict in its state (`core/terminalVerdict.ts`), so a composition mounting
 * it reads the refusal, never the refused text. One read, on every rails turn.
 */
export function withRailsRefusal(stage: FinalStage): FinalStage {
  return async (scope) => {
    if (scope.unsupportedValues?.refused !== true) return stage(scope);
    RAILS_REFUSED.add(scope);
    try {
      await stage(scope);
    } finally {
      RAILS_REFUSED.delete(scope);
    }
    scope.$break('evidence rails refused this answer');
  };
}

/**
 * `.scriptTravelsWithTheAnswer()` around whichever body was chosen: this
 * turn's script rows (`scripts/rows.ts` · `scriptRowsOfTurn`, the last row of
 * each call) composed ONCE into what travels (`scripts/attachment.ts`), handed
 * to the body's capture through `SCRIPTS`. Three reads, only under the arm:
 * the ledger, the turn, and the count of calls past the per-turn rows.
 */
export function withScripts(
  stage: FinalStage,
  travel: ResolvedScriptTravel & { readonly typed?: true },
): FinalStage {
  return async (scope) => {
    const rows = scriptRowsOfTurn(
      scope.findingsLedger as readonly unknown[] | undefined,
      scope.turnNumber as number,
    ).current;
    const attached = scriptsOfAnswer(
      rows,
      travel,
      (scope.scriptsDropped as number | undefined) ?? 0,
    );
    SCRIPTS.set(scope, { attached, typed: travel.typed === true });
    try {
      await stage(scope);
    } finally {
      SCRIPTS.delete(scope);
    }
  };
}
