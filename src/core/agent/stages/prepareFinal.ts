/**
 * prepareFinal — first stage of the agent's "Final" branch subflow.
 *
 * Captures the turn payload (`finalContent` from the LLM's latest
 * content; `newMessages` as the `[user, assistant]` pair the memory-
 * write subflows persist) and emits the per-turn observability
 * brackets (`iteration_end`, `turn_end`).
 *
 * Mounted as the FIRST stage of the final-branch subflow built in
 * `buildAgentChart`. Subsequent memory-write subflows mount AFTER this
 * stage so they have `newMessages` available; `breakFinal` is the
 * terminal stage that stops the ReAct loop.
 *
 * Pure function — no closure over Agent class state. Imported and
 * passed directly to `flowChart(...)` in buildAgentChart.
 *
 * NOT the seam for `messageMiddleware`'s `'output'` half, deliberately.
 * This stage runs inside the Final BRANCH subflow, whose state does not
 * merge back into the run (a branch mount hands its outputMapper the
 * branch's RESULT, not its scope). Rows filed here would land in an
 * isolated commit log and never reach `snapshot.sharedState`, splitting
 * one ledger across two places. The chain runs one stage earlier instead
 * — in the Route decider, in the main chart — and rewrites
 * `llmLatestContent`, which is the value this stage copies. See
 * `stages/route.ts`.
 */

import type { TypedScope } from 'footprintjs';
import type { AnswerAssessmentData } from '../assessment/compose.js';
import {
  composeAnswerWithCoverage,
  copyAnswerCoverage,
} from '../../../semantics/coverage/index.js';
import type { TimeLimitLines } from '../../../semantics/coverage/timeLimits.js';
import type { AgentState } from '../types.js';
import type { FindingsLedger } from '../findings/types.js';
import { presentationOf } from './prepareFinal/presentation.js';
import { withheldByOutputPolicy } from './outputAdmission.js';
import type { FinalStageArms, DisplayNameOf, FinalTurn } from './finalStageContract.js';
import { reviewOperationalAnswer } from '../assessment/answer/receipt/check/operations.js';
import {
  captureTurnPayload,
  ORDINARY,
  scriptTextOf,
  withRailsRefusal,
  withScripts,
  type FinalStage,
} from './prepareFinal/capture.js';
import { finalStandingOf } from './prepareFinal/standing.js';
export type { FinalStageArms, DisplayNameOf } from './finalStageContract.js';

const prepareFinal = (scope: TypedScope<AgentState>, turn = ORDINARY): void => {
  const scripts = scriptTextOf(scope);
  const answer =
    scripts === ''
      ? scope.llmLatestContent
      : composeAnswerWithCoverage(
          scope.llmLatestContent,
          [],
          '',
          '',
          undefined,
          undefined,
          undefined,
          scripts,
        );
  captureTurnPayload(scope, answer, false, undefined, undefined, turn);
};
export const prepareFinalStage = (scope: TypedScope<AgentState>): void => prepareFinal(scope);

/**
 * Configured answer validation is the only door that may release its candidate.
 * The authoritative report lives in the outer Route stage. This defensive
 * final guard prevents a missing report or prior refusal from reaching the
 * capture, its public events or the memory writers mounted after it.
 */
const prepareFinalWithValidation = (scope: TypedScope<AgentState>, turn = ORDINARY): void => {
  if (withheldByValidation(scope)) return;
  captureTurnPayload(scope, scope.llmLatestContent, true, undefined, undefined, turn);
};
export const prepareFinalWithValidationStage = (scope: TypedScope<AgentState>): void =>
  prepareFinalWithValidation(scope);

/**
 * The validated door's guard, ONE owner for both of its stages (with and
 * without the answer layer): a missing report, a failed or unverified enforce
 * report, a prior refusal or a denied answer breaks the branch before the
 * capture — returns `true` when it did.
 */
/**
 * Whether answer validation's report lets its answer be delivered — the one
 * predicate the final guard and the answer layer's AssessAnswer share. Every
 * refusal under validation lands in the report (a prior refusal — denied
 * output, a rails refusal, an outstanding consent — is filed as an unverified
 * `'prior-refusal'` report), so the report alone decides.
 */
export function validatedAnswerMayDeliver(report: AgentState['answerValidation']): boolean {
  return (
    report !== undefined &&
    (report.delivery === 'as-checked' ||
      report.delivery === 'recorded' ||
      report.mode === 'observe' ||
      (report.mode === 'enforce' && report.status === 'passed' && report.schemaAccepted === true))
  );
}

function withheldByValidation(scope: TypedScope<AgentState>): boolean {
  if (
    scope.answerValidationBlocked === true ||
    !validatedAnswerMayDeliver(scope.answerValidation) ||
    scope.messageDeniedReason !== undefined ||
    scope.unsupportedValues?.refused === true
  ) {
    scope.$break('answer validation withheld terminal delivery');
    return true;
  }
  return false;
}

/**
 * `.limitsTravelWithTheAnswer()` on a TYPED answer (`.outputSchema()`) — the
 * SAME stage, with the answer left exactly as the model sent it and the limits
 * carried beside it.
 *
 * Mounted in place of `prepareFinalStage` by both chart builders only when the
 * agent has an output schema AND asked for its limits to travel. The block
 * `prepareFinalWithLimitsStage` appends is prose, and a typed answer followed
 * by prose is not JSON — `runTyped()` threw on every answer that had limits.
 * So nothing is appended here: `finalContent`, the memory turn and
 * `turn_end.finalContent` all carry the model's (peeled) answer, and the limits
 * the block would have printed ride `turn_end.answerCoverage` — a projection
 * of `AgentState.answerCoverage`, which the Route decider committed on the main
 * chart (`./answerCoverage.ts` · `withAnswerCoverage`). The key is read only
 * under this arm: a run that asked for neither never reads it.
 */
const prepareFinalWithLimitsAsData = (scope: TypedScope<AgentState>, turn = ORDINARY): void => {
  const limits = scope.answerCoverage;
  captureTurnPayload(
    scope,
    scope.llmLatestContent,
    false,
    limits === undefined ? undefined : copyAnswerCoverage(limits),
    undefined,
    turn,
  );
};
export const prepareFinalWithLimitsAsDataStage = (scope: TypedScope<AgentState>): void =>
  prepareFinalWithLimitsAsData(scope);

/**
 * `.limitsTravelWithTheAnswer()`'s half of prepare-final — the SAME stage,
 * with the run's declared coverage folded into the answer first.
 *
 * Mounted in place of `prepareFinalStage` by both chart builders when the
 * option is configured on an answer with no output schema, and nowhere else:
 * an agent that did not ask for it runs `prepareFinalStage`, byte for byte,
 * and a TYPED answer runs `prepareFinalWithLimitsAsDataStage` (above), which
 * appends nothing. Written as one stage rather than a second one because
 * everything the capture files must agree about what the answer WAS — a
 * second stage afterwards would leave `turn_end` reporting an answer the
 * caller never saw.
 *
 * It runs AFTER the evidence gate has judged (the gate is in the Route
 * decider, one stage earlier). That ordering is deliberate: the block is
 * composed by the framework out of what the TOOLS declared, so subjecting it
 * to a check for values the MODEL could not support would be asking whether
 * the library grounded itself.
 */
const prepareFinalWithLimits = (
  scope: TypedScope<AgentState>,
  turn = ORDINARY,
  displayNameOf?: DisplayNameOf,
): void => {
  const declared = scope.coverageDeclared;
  const scripts = scriptTextOf(scope);
  const answer =
    (declared !== undefined && declared.length > 0) || scripts !== ''
      ? composeAnswerWithCoverage(
          scope.llmLatestContent,
          declared ?? [],
          '',
          '',
          undefined,
          undefined,
          displayNameOf,
          scripts,
        )
      : scope.llmLatestContent;
  captureTurnPayload(scope, answer, false, undefined, undefined, turn);
};
export const prepareFinalWithLimitsStage = (scope: TypedScope<AgentState>): void =>
  prepareFinalWithLimits(scope);

/**
 * The time layer's limits lines for THIS turn (step T8), composed from the
 * record: one line per `period` row whose result checks hold
 * (`coverage/period.ts` · `periodCheckLine`) and the wall-clock sources'
 * `Clocks` lines (`source-clock` rows; `time/check.ts` · `clocksDiffer`).
 * `undefined` when there is no clock (nothing to render in) or nothing to say.
 */
async function timeLinesOf(scope: TypedScope<AgentState>): Promise<TimeLimitLines | undefined> {
  // The composer (and the renderer it binds) loads only here, under `.time()` — the
  // optional-family law, as `presentationOf`.
  const { timeLimitLinesOf } = await import('../../../semantics/coverage/timeLimits.js');
  return timeLimitLinesOf(
    scope.findingsLedger as FindingsLedger | undefined,
    scope.turnNumber as number | undefined,
  );
}

/**
 * `prepareFinalWithLimitsStage` under `.time()` (the time layer): the same
 * block, each `Period:` line rendered in the run's clock zone with the zone
 * named (`coverage/period.ts` · `periodLine`), and — step T8 — the result
 * checks' lines and the wall-clock sources (`timeLinesOf`). The typed record
 * keeps the declared instants; only the person's line changes.
 */
const prepareFinalWithLimitsInZone = async (
  scope: TypedScope<AgentState>,
  turn = ORDINARY,
  displayNameOf?: DisplayNameOf,
): Promise<void> => {
  const declared = scope.coverageDeclared ?? [];
  const time = await timeLinesOf(scope);
  const scripts = scriptTextOf(scope);
  const answer =
    declared.length > 0 || time !== undefined || scripts !== ''
      ? composeAnswerWithCoverage(
          scope.llmLatestContent,
          declared,
          '',
          '',
          declared.length > 0 || time !== undefined ? await presentationOf(scope) : undefined,
          time,
          displayNameOf,
          scripts,
        )
      : scope.llmLatestContent;
  captureTurnPayload(scope, answer, false, undefined, undefined, turn);
};
export const prepareFinalWithLimitsInZoneStage = (scope: TypedScope<AgentState>): Promise<void> =>
  prepareFinalWithLimitsInZone(scope);

/**
 * `.limitsTravelWithTheAnswer()` on an agent whose inputs layer is armed
 * (honesty layer 2) — the limits stage above, plus the values a tool's
 * `assume` rule filled THIS turn: "Assumed (a tool's rule, not your words)",
 * composed by the framework from the committed `argument` rows
 * (`arguments/serve/assumed.ts` · `assumedBlockOf`), so the model cannot drop it.
 *
 * Mounted in place of `prepareFinalWithLimitsStage` by both chart builders
 * ONLY when both arms are on — the one place the final branch reads the
 * ledger's argument rows, so a run that armed neither never reads the key (a
 * tracked read of a key a run never writes is a phantom context source). With
 * neither coverage nor an assumed value this turn, the answer is unchanged.
 * The block's reader is loaded through `import()` — the optional-family law
 * of docs-next's site budget — so this variant is async where the others are
 * not, and only an armed agent ever mounts it.
 *
 * `readsRewrites` — the agent has a before-tool middleware chain
 * (`.toolMiddleware()`), so a middleware may have rewritten an argument the
 * layer filled: the call then ran with the REWRITE's value, and a line naming
 * the filled one would put a value in the person's answer that the call did
 * not run with. The stage then reads `middlewareDecisions` and leaves such a
 * row out (omit, never deny) — the reading the answer's standing takes
 * (`middleware/rewrites.ts` · `argumentRewritesOf`), which reads the rewrite
 * itself. Without a chain the key can hold no tool rewrite and is never read.
 */
export function prepareFinalWithLimitsAndAssumedStage(
  readsRewrites: boolean,
  inZone = false,
  turn = ORDINARY,
  displayNameOf?: DisplayNameOf,
): FinalStage {
  return async (scope) => {
    const { assumedBlockOf } = await import('../arguments/serve.js');
    const declared = scope.coverageDeclared ?? [];
    // The decisions are read only when there is a row a rewrite could
    // supersede — and only on an agent whose chain can write one.
    const assumed = assumedBlockOf(
      scope.findingsLedger ?? [],
      scope.turnNumber as number,
      readsRewrites
        ? () => [...((scope.middlewareDecisions as readonly unknown[] | undefined) ?? [])]
        : undefined,
    );
    const time = inZone ? await timeLinesOf(scope) : undefined;
    const scripts = scriptTextOf(scope);
    const answer =
      declared.length > 0 || assumed !== '' || time !== undefined || scripts !== ''
        ? composeAnswerWithCoverage(
            scope.llmLatestContent,
            declared,
            assumed,
            '',
            inZone && (declared.length > 0 || assumed !== '' || time !== undefined)
              ? await presentationOf(scope)
              : undefined,
            time,
            displayNameOf,
            scripts,
          )
        : scope.llmLatestContent;
    captureTurnPayload(scope, answer, false, undefined, undefined, turn);
  };
}
type BoundFinalStageArms = Omit<FinalStageArms, 'displayNameOfFor'> & {
  readonly displayNameOf?: DisplayNameOf;
};

/**
 * THE ONE CHOICE of PrepareFinal's body, for both chart builders (the twins
 * cannot drift). Without the answer layer it returns the very stage function
 * each combination of arms has always mounted — same reference, same bytes;
 * with it, the variant that also carries the layer's standing
 * (`prepareFinalWithAnswerLayerStage`).
 */
export function prepareFinalFor(
  arms: FinalStageArms,
): (scope: TypedScope<AgentState>) => void | Promise<void> {
  const { displayNameOfFor, ...declarations } = arms;
  if (displayNameOfFor === undefined) return prepareFinalBound(declarations);
  return (scope) =>
    prepareFinalBound({
      ...declarations,
      displayNameOf: displayNameOfFor(scope),
    })(scope);
}

function prepareFinalBound(
  arms: BoundFinalStageArms,
): (scope: TypedScope<AgentState>) => void | Promise<void> {
  const chosen = finalStageFor(arms);
  const composed =
    arms.scriptTravel === undefined ? chosen : withScripts(chosen, arms.scriptTravel);
  // Under answer validation its guard already stops a rails refusal before the capture.
  const stage =
    arms.evidenceRails === true && arms.hasAnswerValidation !== true
      ? withRailsRefusal(composed)
      : composed;
  if (arms.releaseOutputTokens !== true) return stage;
  return (scope) => {
    if (withheldByOutputPolicy(scope)) return;
    return stage(scope);
  };
}

/** Pick the existing composer; output admission wraps it without recomposing the answer. */
function finalStageFor(arms: BoundFinalStageArms): FinalStage {
  const asksOrigin = arms.hostEndedTurns === true;
  const turn: FinalTurn = {
    releaseTokens: arms.releaseOutputTokens === true,
    asksOrigin,
    ...(arms.stateProvenWindow === true && { stateProvenWindow: true }),
  };
  const bound = turn.releaseTokens || asksOrigin;
  const displayNameOf = arms.displayNameOf;
  // A stage's second argument is the engine's: bind policy here, never as a parameter it fills.
  const select = (
    original: FinalStage,
    body: (
      scope: TypedScope<AgentState>,
      turn: FinalTurn,
      displayNameOf?: DisplayNameOf,
    ) => void | Promise<void>,
  ): FinalStage =>
    bound || displayNameOf !== undefined ? (scope) => body(scope, turn, displayNameOf) : original;
  if (arms.answerLayer !== undefined) {
    return prepareFinalWithAnswerLayerStage(
      {
        validation: arms.hasAnswerValidation === true,
        limitsAsData: arms.coverageLimitsAsData === true,
        limits: arms.attachCoverageLimits === true,
        ...(arms.inputsLayer !== undefined && {
          assumed: { readsRewrites: arms.inputsLayer.rewrites === true },
        }),
        standingLine: arms.answerLayer.standingLine !== undefined,
        ...(arms.timeLayer === true && { inZone: true }),
        ...(displayNameOf !== undefined && { displayNameOf }),
      },
      turn,
    );
  }
  const inZone = arms.timeLayer === true;
  return arms.hasAnswerValidation === true
    ? bound
      ? (scope) => prepareFinalWithValidation(scope, turn)
      : prepareFinalWithValidationStage
    : arms.coverageLimitsAsData === true
    ? bound
      ? (scope) => prepareFinalWithLimitsAsData(scope, turn)
      : prepareFinalWithLimitsAsDataStage
    : arms.attachCoverageLimits === true
    ? arms.inputsLayer !== undefined
      ? prepareFinalWithLimitsAndAssumedStage(
          arms.inputsLayer.rewrites === true,
          inZone,
          turn,
          displayNameOf,
        )
      : inZone
      ? select(prepareFinalWithLimitsInZoneStage, prepareFinalWithLimitsInZone)
      : select(prepareFinalWithLimitsStage, prepareFinalWithLimits)
    : bound
    ? (scope) => prepareFinal(scope, turn)
    : prepareFinalStage;
}

/** The answer layer's standing as detached plain data — the fields the projection declares, nothing else. */
function copyAssessment(value: AnswerAssessmentData): AnswerAssessmentData {
  return {
    ...(value.ruleVersion && { ruleVersion: value.ruleVersion }),
    ...(value.compared && { compared: true as const }),
    ...(value.comparisonsTruncated && { comparisonsTruncated: true as const }),
    assessment: value.assessment,
    standing: value.standing,
    reasons: [...value.reasons],
    checked: value.checked.map((c) => ({ layer: c.layer, check: c.check, ran: c.ran, of: c.of })),
    ...(value.review !== undefined && { review: { ...value.review } }),
  };
}

/**
 * PrepareFinal under the ANSWER LAYER (honesty layer 4): the same capture,
 * plus the standing its stage filed one stage earlier (`assessment/stage.ts` ·
 * `assessAnswerStage`) — on `turn_end` as `answerAssessment`, and, under
 * `.answerLayer({ standingLine: true })`, as one line appended to a PROSE answer.
 *
 * Every other arm keeps its own law: the validated door delivers exactly the
 * judged bytes (the line is refused beside `.answerValidation()` at build); a
 * typed answer is never touched (the line is refused beside `.outputSchema()`,
 * and its limits still travel as data); a prose answer under
 * `.limitsTravelWithTheAnswer()` still gets the limits block — and when the
 * line is on, the line names the assumed values and the "Assumed" block is
 * not appended too (one composer for one fact). The answer is composed by the
 * one composer (`coverage/answer.ts` · `composeAnswerWithCoverage`); with
 * nothing to append it is the model's answer, byte for byte.
 */
export function prepareFinalWithAnswerLayerStage(
  o: {
    readonly validation: boolean;
    readonly limitsAsData: boolean;
    readonly limits: boolean;
    /** The inputs layer is armed beside the prose limits block. */
    readonly assumed?: { readonly readsRewrites: boolean };
    readonly standingLine: boolean;
    /** The time layer is armed — `Period:` lines render in the clock's zone. */
    readonly inZone?: true;
    /** A tool's `displayName` — the limits block names an item's calls in the app's words. */
    readonly displayNameOf?: DisplayNameOf;
  },
  turn = ORDINARY,
): FinalStage {
  return async (scope) => {
    const filed = scope.$getValue('answerAssessment') as AnswerAssessmentData | undefined;
    const assessed = filed === undefined ? undefined : copyAssessment(filed);
    if (o.validation) {
      if (withheldByValidation(scope)) return;
      captureTurnPayload(scope, scope.llmLatestContent, true, undefined, assessed, turn);
      return;
    }
    if (o.limitsAsData) {
      const limits = scope.answerCoverage;
      captureTurnPayload(
        scope,
        scope.llmLatestContent,
        false,
        limits === undefined ? undefined : copyAnswerCoverage(limits),
        assessed,
        turn,
      );
      return;
    }
    const { line, standing } = finalStandingOf(scope, o.standingLine);
    // Unbound operational claims cannot be salvaged by appending a
    // disclaimer. Withhold the whole free-form draft, retaining the exact
    // candidate only in the run record. Typed and validated bytes have
    // their own delivery contracts above.
    const prose =
      'answerExecutionClaims' in scope && scope.answerExecutionClaims?.operational !== undefined
        ? reviewOperationalAnswer(scope.answerExecutionClaims.operational, line !== '')
        : scope.llmLatestContent;
    const declared = o.limits ? scope.coverageDeclared ?? [] : [];
    let assumed = '';
    // The "Assumed" block when no line names the assumed values: the line arm is
    // off, or its mode left the line off this answer (one composer for one fact,
    // and an assumed value is never dropped from the limits).
    if (o.limits && o.assumed !== undefined && line === '') {
      const { assumedBlockOf } = await import('../arguments/serve.js');
      const readsRewrites = o.assumed.readsRewrites;
      assumed = assumedBlockOf(
        scope.findingsLedger ?? [],
        scope.turnNumber as number,
        readsRewrites
          ? () => [...((scope.middlewareDecisions as readonly unknown[] | undefined) ?? [])]
          : undefined,
      );
    }
    const time = o.limits && o.inZone === true ? await timeLinesOf(scope) : undefined;
    const scripts = scriptTextOf(scope);
    const answer =
      declared.length > 0 || assumed !== '' || line !== '' || time !== undefined || scripts !== ''
        ? composeAnswerWithCoverage(
            prose,
            declared,
            assumed,
            line,
            o.inZone === true && (declared.length > 0 || time !== undefined)
              ? await presentationOf(scope)
              : undefined,
            time,
            o.displayNameOf,
            scripts,
          )
        : prose;
    captureTurnPayload(scope, answer, false, undefined, assessed, turn, standing);
  };
}
