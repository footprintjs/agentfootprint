import { findingsReferenceRefusal, type FindingsRequest } from '../findings/admission.js';
import { ownsReservedArgument, splitFindings } from '../findings/reserved.js';
/**
 * honesty/mounts — where the honesty layers' subflows mount, in ONE place both
 * chart builders call, so the twin builders cannot drift.
 *
 * Pattern: a conditional mount (the WrapUp precedent): a layer that is not
 *          armed adds nothing — no stage, no key, no event — so the chart is
 *          byte-identical to the one the agent always built.
 * Role:    core/agent. Mounts map argument and findings data at their boundary.
 *          The inputs stage adapters in `inputs/` connect the ledger's emit
 *          half to the argument stages, so `arguments/` stays a leaf.
 *
 * ## The inputs layer — `sf-inputs`, after the LLM call and before Route
 *
 * A footprintjs decider branch can loop only to a stage declared before the
 * decider and has no continuation of its own (footprintjs's builder,
 * `DeciderList._applyBranchLoop`), so "between CallLLM and ToolCalls" can only
 * mean after the LLM call and before Route. The layer runs once per batch and acts only when Route's own
 * predicate (`stages/routeDispatch/willDispatch.ts`) says the batch dispatches.
 *
 * Handed (the input mapping, frozen inside the subflow): the batch
 * (`llmLatestToolCalls`, raw), the dispatch predicate's values and
 * `turnNumber` — and, only when this turn KEPT an answer the batch that asked
 * could not use (`arguments/kept.ts`), those answers. Never the ledger, never
 * a tool — tools are closures, read through the shared dispatch resolver
 * (`stages/toolResolver.ts`) so the rules checked are the rules of the
 * implementation that will run.
 *
 * Returned (the output mapping, `arrayMerge: Replace` — the loop-crossed mount
 * law): the rows, merged into the ledger in ONE write by the ledger's pure half
 * (`findings/ledger.ts` · `appendRows`), and `argumentResolutions`, one entry
 * per call to fill or refuse. Nothing to return → nothing is written.
 *
 * The stage bodies (`arguments/subflow.ts`) load through `import()` on first
 * use — the optional-family law — so a plain agent's graph never carries them.
 *
 * ## Declared sources (`.findings({ argumentSources: true })`, `.inputsLayer({ argumentSources: true })`)
 *
 * Under the arm the mount also hands the layer the RAW pieces its checks read
 * (`sourceInputs`): the served history, the composed system prompt's records,
 * the ledger's standing rows and `answered` argument rows (never the whole
 * ledger), the previous batch's result ids, the run's `userMessageFrom`
 * constant and the receipt of the tickets the library placed (all read by
 * `sourceInputs.ts` · `sourceInputsOf`) — and two closures, both from
 * `honesty/sourceCorpus.ts` (loaded on the first armed batch): the calls'
 * `from` entries through the ONE reader of
 * `_findings` (`sourceCorpus.ts` · `declaredSourcesOf`, over
 * `findings/declaration.ts` · `readDeclaration`), and the corpora
 * (`sourceCorpus.ts` · `sourceCorpusOf`).
 *
 * ## The answer layer — the head of the final branch
 *
 * A footprintjs decider branch is one node with no continuation, so the answer
 * layer cannot sit BETWEEN Route and Final; it heads the final branch instead
 * (adopted Q3). The final branch is a subflow, and footprintjs starts every
 * chart with a function stage, so the layer is that first stage:
 * `assess-answer`, then PrepareFinal (`startFinalBranch`). It reads the
 * committed keys the fold reads — only those the agent's arms can write
 * (`answerFoldReads`, decided at build) — and hands PrepareFinal the standing
 * as data inside the branch. It files no rows of its own: the witness rows it
 * folds are filed by the Route decider (`assessment/witness.ts`), and the
 * branch mount's output mapping receives the branch's RESULT (the answer
 * string every composition that mounts an agent reads), never its scope — so
 * the mapping stays byte-identical when the layer is armed.
 */

import { ArrayMergeMode } from 'footprintjs/advanced';
import { flowChart } from 'footprintjs';
import type { FlowChartBuilder, StructureRecorder, TypedScope } from 'footprintjs';

import { STAGE_IDS, SUBFLOW_IDS, milestoneTagsFor } from '../../../lib/conventions.js';
import { assessmentHead } from './verifierStages.js';
import { sourceInputsOf } from './sourceInputs.js';
import { timeInputsOf } from './timeInputs.js';
import { keptThisTurn } from '../arguments/kept.js';
import type { ArgumentRow } from '../arguments/rows.js';
import type { ArgumentResolution, BatchCall } from '../arguments/resolve.js';
import type { CallWindowRow } from '../../../time/rows.js';

import type { PeriodRow } from '../../../semantics/coverage/period.js';
import { appendRows } from '../findings/ledger.js';
import type { FindingsRow } from '../findings/types.js';
import { resultsLayerInput } from './resultsInput.js';
import type { AnswerFoldKey } from './answerFoldReads.js';
import type { AgentState } from '../types.js';
import { buildInputsSubflow } from './inputs/chart.js';
import type { InputsMountDeps } from './inputsMountContract.js';
import { buildResultsSubflow } from './results/chart.js';
import type { ResultsMountDeps } from './resultsMountContract.js';
export type { InputsMountDeps } from './inputsMountContract.js';
export type { ResultsMountDeps } from './resultsMountContract.js';
export { batchToJudge, timeOfBatch } from './resultsInput.js';

/**
 * Mount the inputs layer after the LLM call and before Route — or return the
 * builder untouched when the layer is not armed (`deps === undefined`), so an
 * agent without it builds the chart it always built. Both chart builders call
 * this, at the same place.
 */
export function mountInputsLayer<B extends FlowChartBuilder>(
  builder: B,
  deps: InputsMountDeps | undefined,
): B {
  if (deps === undefined) return builder;
  return builder
    .addSubFlowChartNext(SUBFLOW_IDS.INPUTS, buildInputsSubflow(deps), 'Inputs', {
      inputMapper: (parent: Record<string, unknown>, binding) => {
        if (binding === undefined) throw new TypeError('Inputs require the native parent binding');
        const toolOf = deps.toolOfFor(binding);
        // Read under Route's own short-circuit: the budget policy only once a
        // budget was hit (the key exists only on an agent that configured one).
        const costBudgetHit = parent.costBudgetHit as boolean | undefined;
        const costBudgetOnExceed =
          costBudgetHit === true
            ? (parent.costBudgetOnExceed as 'warn' | 'halt' | undefined)
            : undefined;
        // The answers this turn kept for a call it could not finish — the key
        // exists only after such a refusal, so every other run hands nothing.
        const kept = keptThisTurn(parent.argumentAnswersKept, parent.turnNumber as number);
        const proposed = (parent.llmLatestToolCalls as readonly BatchCall[] | undefined) ?? [];
        const calls =
          deps.findings === true
            ? proposed.filter((call) => {
                const schema = toolOf(call.name)?.schema;
                if (
                  schema !== undefined &&
                  ownsReservedArgument({
                    name: schema.name,
                    description: '',
                    inputSchema: schema.inputSchema ?? {},
                  })
                )
                  return true;
                const declaration = splitFindings(call.args);
                return (
                  findingsReferenceRefusal(
                    declaration.findings,
                    (parent.findingsRequest as readonly [FindingsRequest] | undefined)?.[0],
                    parent.iteration as number,
                    declaration,
                  ) === undefined
                );
              })
            : proposed;
        // The time layer: this turn's clock and readings — only under the arm, for a batch with calls.
        const timeInputs =
          deps.time !== undefined && calls.length > 0
            ? timeInputsOf(parent, deps.time.allowProven === true)
            : undefined;
        return {
          calls,
          iteration: parent.iteration as number,
          maxIterations: parent.maxIterations as number,
          ...(costBudgetHit !== undefined && { costBudgetHit }),
          ...(costBudgetOnExceed !== undefined && { costBudgetOnExceed }),
          // Route's sixth dispatch value: the key exists only on a run whose
          // tools went off after the evidence revision, so every other run
          // hands nothing new.
          ...(deps.toolsOffAfterRevision === true &&
            parent.toolsOffAfterRevision === true && { toolsOff: true as const }),
          turnNumber: parent.turnNumber as number,
          ...(kept.length > 0 && { argumentAnswersKept: kept }),
          // Declared sources: the pieces the checks read — only under the arm,
          // and only for a batch with calls to check.
          ...(deps.sources !== undefined &&
            calls.length > 0 && { sourceInputs: sourceInputsOf(parent) }),
          ...(timeInputs !== undefined && { timeInputs }),
        };
      },
      outputMapper: (sf: Record<string, unknown>, parent: Record<string, unknown>) => {
        const rows: readonly FindingsRow[] = [
          ...((sf.argumentRows as readonly ArgumentRow[] | undefined) ?? []),
          // The time layer's `call-window` rows ride the same ONE write; they fire no event.
          ...((sf.argumentWindowRows as readonly CallWindowRow[] | undefined) ?? []),
        ];
        const resolutions =
          (sf.argumentResolutions as readonly ArgumentResolution[] | undefined) ?? [];
        return {
          // ONE committed copy per layer run — the rows this batch filed,
          // merged by the ledger's pure half; the events already fired inside.
          ...(rows.length > 0 && {
            findingsLedger: appendRows(
              [...((parent.findingsLedger as readonly FindingsRow[] | undefined) ?? [])],
              rows,
            ).ledger,
          }),
          ...(resolutions.length > 0 && { argumentResolutions: [...resolutions] }),
          ...(deps.declarationCorrection !== undefined && {
            argumentSourceOmissionRows: [
              ...((sf.argumentSourceOmissionRows as readonly ArgumentRow[] | undefined) ?? []),
            ],
          }),
        };
      },
      arrayMerge: ArrayMergeMode.Replace,
    })
    .tag(...milestoneTagsFor(SUBFLOW_IDS.INPUTS));
}

// ─── The results layer — `sf-results`, at the loop head (honesty layer 3) ──

/**
 * Mount the results layer at the LOOP HEAD — or return the builder untouched
 * when the layer is not armed (`deps === undefined`), so an agent without it
 * builds the chart it always built. Both chart builders call this at the same
 * place — immediately before the window strategy's `Compact` stage (or the
 * loop target that stands there) — and make the mount the loop target
 * (`RESULTS_LOOP_TARGET`), the `Compact` precedent: the layer reads the batch
 * just run before any window strategy folds it away.
 *
 * Returned (the output mapping, `arrayMerge: Replace` — the loop-crossed mount
 * law): the rows, merged into the ledger in ONE write by the ledger's pure
 * half. Nothing to return → nothing is written.
 */
export function mountResultsLayer<B extends FlowChartBuilder>(
  builder: B,
  deps: ResultsMountDeps | undefined,
): B {
  if (deps === undefined) return builder;
  return builder
    .addSubFlowChartNext(SUBFLOW_IDS.RESULTS, buildResultsSubflow(deps), 'Results', {
      inputMapper: resultsLayerInput,
      outputMapper: (sf: Record<string, unknown>, parent: Record<string, unknown>) => {
        const rows = (sf.periodRows as readonly PeriodRow[] | undefined) ?? [];
        return rows.length === 0
          ? {}
          : {
              // ONE committed copy per layer run — the rows this batch filed,
              // merged by the ledger's pure half; the events already fired inside.
              findingsLedger: appendRows(
                [...((parent.findingsLedger as readonly FindingsRow[] | undefined) ?? [])],
                rows,
              ).ledger,
            };
      },
      arrayMerge: ArrayMergeMode.Replace,
    })
    .tag(...milestoneTagsFor(SUBFLOW_IDS.RESULTS));
}

/** The loop target the results layer's mount becomes when armed — `tool-calls` and every re-ask loop back to it. */
export const RESULTS_LOOP_TARGET: string = SUBFLOW_IDS.RESULTS;

// ─── The answer layer (honesty layer 4) ─────────────────────────────────

/** What an agent with the answer layer armed hands the final branch — build-time facts, never scope. */
export interface AnswerMountDeps {
  readonly retainedCitationsFor?: (
    scope: object,
  ) => import('../citations/accepted.js').RetainedCitationReport | undefined;
  readonly omissionCheckFor?: (
    scope: object,
  ) => import('./sourceOmission.js').OmissionCheck | undefined;
  /** The committed keys the fold reads — only those this agent's arms can write (`answerFoldReads`). */
  readonly reads: readonly AnswerFoldKey[];
  /**
   * `.answerLayer({ standingLine })` — compose one line for a prose answer, in
   * the answers its mode says it for (`true` is `'always'`).
   */
  readonly standingLine?: import('../assessment/compose.js').StandingLineWhen;
  /** `.answerValidation()` is armed: an answer its report withholds is never assessed. */
  readonly validated?: true;
  readonly verifierBindings?: readonly import('../../../answer-validation/verification/pin.js').VerificationBinding[];
  /**
   * A tool's `displayName` (the app's words), read through the agent's own
   * tools — present only where a tool can declare one; the line names a
   * reason's calls in those words (`assessment/stage.ts`).
   */
  readonly displayNameOfFor?: (scope: object) => (toolName: string) => string | undefined;
}

type AnswerStageModule = typeof import('../assessment/stage.js');

let answerStageModule: Promise<AnswerStageModule> | undefined;

/** The answer layer's stage body, loaded once per process on the first armed answer. */
function loadAnswerStage(): Promise<AnswerStageModule> {
  answerStageModule ??= import('../assessment/stage.js');
  return answerStageModule;
}

/** PrepareFinal's description — one string, whichever stage heads the branch. */
const PREPARE_FINAL_DESCRIPTION = 'Capture turn payload (finalContent + newMessages)';

/**
 * Start the final branch with enrolled verifier decisions and the armed assessment,
 * then PrepareFinal — or PrepareFinal alone when it is not, built exactly as
 * both chart builders always built it (same name, stage id, options and tags),
 * so an agent without the layer builds a byte-identical branch. Both builders
 * call this, so the twins cannot drift.
 */
export function startFinalBranch(
  answer: AnswerMountDeps | undefined,
  prepareFinal: (scope: TypedScope<AgentState>) => void | Promise<void>,
  structureRecorders: readonly StructureRecorder[] | undefined,
): FlowChartBuilder<any, TypedScope<AgentState>> {
  const recorders = structureRecorders !== undefined && {
    structureRecorders: [...structureRecorders],
  };
  if (answer === undefined) {
    return flowChart<AgentState>('PrepareFinal', prepareFinal, STAGE_IDS.PREPARE_FINAL, {
      ...recorders,
      description: PREPARE_FINAL_DESCRIPTION,
      tags: milestoneTagsFor(STAGE_IDS.PREPARE_FINAL),
    });
  }
  const { verifierBindings, ...assessment } = answer;
  const assess = async (scope: TypedScope<AgentState>): Promise<void> => {
    const { displayNameOfFor, omissionCheckFor, retainedCitationsFor, ...declarations } =
      assessment;
    const retainedCitations = retainedCitationsFor?.(scope);
    const checkOmission = omissionCheckFor?.(scope);
    const displayNameOf = displayNameOfFor?.(scope);
    await (
      await loadAnswerStage()
    ).assessAnswerStage(scope, {
      ...declarations,
      ...(checkOmission && { checkOmission }),
      ...(retainedCitations !== undefined && { retainedCitations }),
      ...(displayNameOf !== undefined && { displayNameOf }),
    });
  };
  return assessmentHead(verifierBindings, assess, recorders || {})
    .addFunction(
      'PrepareFinal',
      prepareFinal as never,
      STAGE_IDS.PREPARE_FINAL,
      PREPARE_FINAL_DESCRIPTION,
    )
    .tag(...milestoneTagsFor(STAGE_IDS.PREPARE_FINAL));
}
