/**
 * assessment/stage — the answer layer's run-time half (honesty layer 4): ONE
 * stage at the head of the final branch that folds the answer's standing from
 * the committed record, files it as data for PrepareFinal, and announces it.
 *
 * Pattern: Fold + Lens over the Trace. The stage reads committed state only —
 *          the keys the one fold reads, value-conditionally (`reads`, decided
 *          at build from the agent's arms) — runs `assessAnswer` over them,
 *          and serves the result three ways: `answerAssessment` for
 *          PrepareFinal's `turn_end.answerAssessment`, one
 *          `agentfootprint.answer.assessed` event, and — under its own arm,
 *          for the standings its mode says it for — one line for the person
 *          (`compose.ts` · `standingLineOf`, `standingLineSaid`).
 * Role:    core/ layer. Loaded through `import()` by the mount
 *          (`honesty/mounts.ts` · `startFinalBranch`) on the first armed
 *          answer — the optional-family law — so a plain agent's graph never
 *          carries it, the fold or the composer.
 * Emits:   `agentfootprint.answer.assessed` — once per answer: the value, its
 *          rendering, the reason kinds and the checks that ran. Never a value
 *          or a quote.
 *
 * ## The equality law
 *
 * The in-run standing IS the read-after standing: this stage folds the same
 * committed keys `assessAnswer(recording)` reads afterwards, with the same
 * pure function, at the one moment nothing after it can change them — after
 * the Route decider committed its verdicts and witness rows, before the final
 * branch captures the turn (which writes nothing the fold reads). Pinned by
 * `test/core/agent/assessment/answer-layer-equality.test.ts` across pause and
 * resume, a continued conversation, typed answers, the evidence revision, a
 * limit that cut the turn short, and an agent mounted in a composition.
 *
 * ## Why one stage, and not a subflow
 *
 * The design drew the layer as a subflow heading the final branch. footprintjs
 * starts every chart with a function stage (`FlowChartBuilder.start`), so a
 * subflow cannot be the first node of the final branch without an empty stage
 * before it — and a nested mount would commit a second copy of the history the
 * final branch was handed, in its own seed. The final branch is already an
 * isolated subflow, and the layer's run-time work is one fold: one stage keeps
 * the isolation the design wanted without either cost. Its verdicts are
 * DECLARED and VERIFIED where they always were (the Route decider's checks),
 * RECORDED there too (the witness rows, `witness.ts`), and FOLDED here.
 */

import type { TypedScope } from 'footprintjs';

import { typedEmit } from '../../../recorders/core/typedEmit.js';
import type { AgentState } from '../types.js';
import { validatedAnswerMayDeliver } from '../stages/prepareFinal.js';
import { retainedStateValue } from '../../../redaction/runRedaction.js';
import type { AnswerLayerArm } from './answerLayerOptions.js';
import { isLibraryLimit } from './results/library-did/stage.js';
import { isRetrievalReason } from './results/retrieval/stage.js';
import { assessLive } from './assess.js';
import { assumedValuesSourceOf } from './assumedValues.js';
import { citationRecordForWarning } from './answer/citations/record.js';
import { isExecutionClaimWitness } from './answer/receipt/record.js';
import type { AnswerAssessment } from './types.js';
import {
  assessmentDataOf,
  rewrittenBehind,
  standingFactsOf,
  standingDisplayNames,
  standingLineOf,
  standingLineDisposition,
  type StandingAssumedValue,
} from './compose.js';

/** What the mount hands the stage — build-time facts, never scope. */
export interface AnswerStageDeps extends AnswerLayerArm {
  readonly retainedCitations?: import('../citations/accepted.js').RetainedCitationReport;
  readonly checkOmission?: import('../honesty/sourceOmission.js').OmissionCheck;
  /** The committed keys the fold reads — only those this agent's arms can write. */
  readonly reads: readonly string[];
  /** `.answerValidation()` is armed: an answer its report withholds is never assessed. */
  readonly validated?: true;
  /**
   * The app's words for a call of a tool — its `displayName`, read through the
   * agent's own tools (`lib/displayName.ts` · `readDisplayName`). Present only
   * on an agent where a tool can declare one; the line then names a reason's
   * calls in those words. Absent → the line is the bytes it always was.
   */
  readonly displayNameOf?: (toolName: string) => string | undefined;
}

/**
 * The fold's record, read off the final branch's scope: each key in `reads`
 * that holds a value, as the committed object itself (`$getValue` — never a
 * live proxy; the fold only reads). A key no stage wrote is simply absent, as
 * it is from the snapshot a later reader folds. The answer review's
 * pre-answer fold reads through it too (`answerReview/fold.ts`).
 */
export function committedRecordOf(
  scope: TypedScope<AgentState>,
  reads: readonly string[],
): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const key of reads) {
    // An absent optional report contributes no reason and must leave no read in the record.
    if (
      (key === 'llmLatestStopReason' ||
        key === 'sourceConsultation' ||
        key === 'timeScope' ||
        key === 'answerExecutionClaims') &&
      !(key in scope)
    )
      continue;
    const value = scope.$getValue(key);
    if (value !== undefined) record[key] = value;
  }
  return record;
}

/**
 * This turn's assumed values for the line — the "Assumed" block's own reading
 * (`arguments/serve/assumed.ts` · `assumedLinesFor`), over the same record the fold
 * read, from the source `assumedValues.ts` · `assumedValuesSourceOf` chooses (the
 * answer account rebuilds the line from the same choice). The reader loads
 * only when the fold says a value was assumed.
 */
async function assumedValuesOf(
  assessed: AnswerAssessment,
  record: Readonly<Record<string, unknown>>,
): Promise<readonly StandingAssumedValue[]> {
  const source = assumedValuesSourceOf(assessed, record);
  if (source === undefined) return [];
  const { assumedLinesFor } = await import('../arguments/serve.js');
  return assumedLinesFor(source.ledger, source.turn, source.readDecisions);
}

/**
 * The answer layer's stage: fold, file, announce — and, under its own arm,
 * compose the line. Label only: it never asks, refuses or edits the reply.
 */
export async function assessAnswerStage(
  scope: TypedScope<AgentState>,
  deps: AnswerStageDeps,
): Promise<void> {
  const record = committedRecordOf(scope, deps.reads);
  // An answer answer validation withholds is never delivered, so it is never
  // assessed — decided from the report the fold already read (no other read);
  // PrepareFinal's guard then stops the branch.
  if (
    deps.validated === true &&
    !validatedAnswerMayDeliver(record.answerValidation as AgentState['answerValidation'])
  ) {
    return;
  }
  const citations = record.answerCitations;
  if (deps.retainedCitations !== undefined) {
    // The writer retains the report before private mapper inputs can mask
    // unrelated equal values in its public offsets or citation slots.
    record.answerCitations = deps.retainedCitations.record;
  } else if (citations !== undefined) {
    record.answerCitations = citationRecordForWarning(
      citations,
      retainedStateValue(scope, 'answerCitations', citations),
    );
  }
  const assessed = assessLive(
    { sharedState: record },
    undefined,
    (key, value) => retainedStateValue(scope, key, value),
    deps.checkOmission,
  );
  // Filed for PrepareFinal (`turn_end.answerAssessment`), one stage later.
  scope.answerAssessment = assessmentDataOf(assessed);
  // The event carries its own fresh copy — detached plain data, never the
  // object the scope now holds (deferred delivery clones what it captures).
  typedEmit(scope, 'agentfootprint.answer.assessed', {
    turn: scope.turnNumber as number,
    iteration: scope.iteration as number,
    ...assessmentDataOf(assessed),
  });
  // The line's mode decides whether THIS answer gets one — the data above went out either way.
  const display = standingLineDisposition(deps.standingLine, assessed, deps.standingLineRaiseOn);
  if (display === 'omitted-by-raise-on' || 'answerStandingLineOmittedByRaiseOn' in scope) {
    scope.answerStandingLineOmittedByRaiseOn = display === 'omitted-by-raise-on' ? true : undefined;
  }
  if (display !== 'show') return;
  const data = assessmentDataOf(assessed);
  const assumed = await assumedValuesOf(assessed, record);
  // The app's words for the calls the reasons rest on — only tools that declare them.
  const displayNames =
    deps.displayNameOf === undefined
      ? new Map<string, string>()
      : standingDisplayNames(assessed, assumed, deps.displayNameOf);
  scope.answerStandingLine = standingLineOf(
    data,
    assumed,
    rewrittenBehind(assessed),
    displayNames.size > 0 ||
      assessed.timeScope !== undefined ||
      assessed.reasons.some(
        ({ detail, witness }) => detail !== undefined || witness.some(isExecutionClaimWitness),
      ) ||
      data.reasons.some(
        (reason) =>
          isLibraryLimit(reason) ||
          isRetrievalReason(reason) ||
          reason === 'check-unreachable' ||
          reason === 'call-not-completed' ||
          reason === 'work-not-finished' ||
          reason === 'result-dropped-from-window' ||
          reason === 'value-contingent' ||
          reason === 'step-skipped',
      )
      ? standingFactsOf(assessed, displayNames, record, () =>
          retainedStateValue(scope, 'settledToolCalls', record.settledToolCalls),
        )
      : undefined,
  );
  // Filed for PrepareFinal (`turn_end.standingLineNames`): the words the record keeps, so a
  // reader rebuilds the very line (`answer-account/facts/standing.ts` · `appendedStandingLine`).
  if (displayNames.size > 0) scope.answerStandingNames = Object.fromEntries(displayNames);
}
