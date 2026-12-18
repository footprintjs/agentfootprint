import { servedRun } from '../../../../../answer-validation/verification/fields/live.js';
import { callOccurrenceField, readCallOccurrenceKey } from '../../../../../lib/callOccurrence.js';
import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../../types.js';
import type { Tool } from '../../../../../tools/tools.js';
import type { CallArguments, CallExecution, CallResultCell } from '../contracts/callCells.js';
import type { DispatchCall } from '../contracts/batchCall.js';
import type { DispatchBatchFrame } from '../contracts/dispatchBatch.js';
import type { ToolCallOperations } from '../compose.js';
import { sourceLanding } from '../../../sourceEvidence/landing.js';
import { sourceEvidenceHaltOf } from '../../../sourceEvidence/permissions.js';
import { keepNegativeResultOut } from '../../../negativeClaims/capture.js';
import { bodyInHistory } from '../../../../../injection-engine/skillContext.js';
import { librarySkillBodyOf } from '../../../../../injection-engine/skillTools.js';
import { recordSkillBody } from '../../../../../injection-engine/skillBodyEvidence.js';
import { skillActivationConfirmation } from '../../../../../injection-engine/skillToolDescriptors.js';

interface FinalizeCallFrame {
  readonly tool: Tool | undefined;
  readonly tc: DispatchCall;
  readonly batch: DispatchBatchFrame;
  readonly callArguments: CallArguments;
  readonly execution: CallExecution;
  readonly outcome: CallResultCell;
  readonly skillRejected: boolean;
  readonly sourceEvidenceArmed: boolean;
  /**
   * The skill context is `listed` and the library's own `read_skill` answered
   * (`skillTools.ts` · `isLibrarySkillReader`, provenance, never the name): its
   * result is a registered skill's body, the app's own text, so it is neither
   * placed by reference nor cut by the result cap.
   */
  readonly libraryBody?: boolean;
}

/** Final governance, placement, cap and native result contracts precede every delivery. */
export async function finalizeCallResult(
  scope: TypedScope<AgentState>,
  operations: ToolCallOperations,
  frame: FinalizeCallFrame,
) {
  const { tool, tc, batch, callArguments, execution, outcome } = frame;
  const occurrence = callOccurrenceField(tc.callOccurrenceKey);
  const skillId = frame.libraryBody === true ? callArguments.callArgs.id : undefined;
  const originalBody =
    typeof skillId === 'string' &&
    tc.callOccurrenceKey !== undefined &&
    execution.toolResultExecution === 'returned' &&
    !execution.denied &&
    !execution.ceilingRefused &&
    !outcome.error &&
    !frame.skillRejected
      ? librarySkillBodyOf(tool, skillId)
      : undefined;
  let landedSkillBody = originalBody !== undefined && outcome.result === originalBody;
  if (
    landedSkillBody &&
    typeof skillId === 'string' &&
    (scope.servedSystemSkillBodies?.some((record) => record.sourceId === skillId) === true ||
      bodyInHistory(skillId, originalBody, batch.newHistory))
  ) {
    outcome.result = skillActivationConfirmation(skillId);
    landedSkillBody = false;
  }
  // ── The after-tool moment ────────────────────────────────────────
  // An allowed hook can edit the object in place. Capture only an eligible
  // result's unwrapped fields, separately from the original returned identity.
  const returned =
    execution.executed &&
    execution.toolResultExecution === 'returned' &&
    !outcome.error &&
    !execution.denied &&
    !execution.ceilingRefused &&
    !frame.skillRejected;
  if (returned)
    servedRun(scope)?.beforeResultHooks(
      tc.name,
      tc.id,
      readCallOccurrenceKey(tc) ?? undefined,
      outcome.result,
    );
  const delivery = execution.executed
    ? await operations.afterMoment(scope, {
        ...occurrence,
        ...(tool && { tool }),
        toolName: tc.name,
        toolCallId: tc.id,
        iteration: batch.iteration,
        args: callArguments.callArgs,
        result: outcome.result,
        returned,
        negativeResultId: execution.negativeDispatch?.resultId,
        ...(execution.resultFinalizer && { onSourceWithheld: execution.resultFinalizer.withheld }),
        ...(outcome.error === true && { error: true }),
        history: batch.newHistory,
        ...(batch.runIdentity && { identity: batch.runIdentity }),
        ...(batch.env.signal && { signal: batch.env.signal }),
      })
    : undefined;
  if (delivery?.deniedByHook) execution.deniedByHook = true;
  const rawModelResult = delivery === undefined ? outcome.result : delivery.modelResult;
  const sourceHalt = frame.sourceEvidenceArmed ? sourceEvidenceHaltOf(scope) : undefined;
  if (sourceHalt !== undefined) {
    execution.denied = true;
    execution.haltContext ??= sourceHalt;
  }
  // Placement next (9.22.0) — the operator's ref-ing, judged on what
  // the chain let through (a rule that already summarized a huge
  // result is measured on what it produced, the same reasoning as the
  // cap). Over the threshold, the payload is checked into the store
  // and BOTH channels carry the ticket; the truncation net below then
  // measures the ticket. A refused/denied/errored call is never
  // placed: a refusal is already short, and 'tool-result/<name>' must
  // never claim an error is the tool's result.
  const libraryBody =
    frame.libraryBody === true &&
    execution.executed &&
    !outcome.error &&
    !execution.denied &&
    !frame.skillRejected;
  const placedValues = await operations.placeResults(
    scope,
    { toolName: tc.name, toolCallId: tc.id, iteration: batch.iteration, ...occurrence },
    { result: outcome.result, modelResult: rawModelResult },
    execution.executed &&
      !outcome.error &&
      !execution.denied &&
      !execution.ceilingRefused &&
      !libraryBody,
  );
  // The write seam (9.77.0) — judged on `result`, the tool's own answer,
  // and on `newHistory`, which at this point holds every earlier tool
  // result and not yet this one. Same guard the placement decision uses:
  // a call that did not run, errored, was denied or had its payload
  // refused has no lookup answer to read.
  operations.noticeEmptyLookup(
    scope,
    { toolName: tc.name, toolCallId: tc.id, iteration: batch.iteration },
    callArguments.callArgs,
    outcome.result,
    batch.newHistory,
    execution.executed && !outcome.error && !execution.denied && !execution.ceilingRefused,
  );
  // The ceiling, last — after the tool, after the chain. A rule that
  // already summarized a huge result is measured on what it produced, so
  // the cap composes with governance rather than pre-empting it.
  let capped: ReturnType<ToolCallOperations['capResults']> = libraryBody
    ? placedValues
    : operations.capResults(tc.name, placedValues);
  const modelResultCapped = !Object.is(capped.modelResult, placedValues.modelResult);
  const uncapped = capped.modelResult === placedValues.modelResult;
  const refusal =
    execution.resultFinalizer === undefined
      ? undefined
      : await execution.resultFinalizer(capped.modelResult, {
          ...sourceLanding(execution, outcome, uncapped),
          ...(!uncapped && { unavailableReason: 'result-capped' as const }),
        });
  if (refusal !== undefined) {
    if (execution.negativeDispatch !== undefined)
      keepNegativeResultOut(scope, execution.negativeDispatch.resultId);
    execution.ceilingRefused = true;
    outcome.result = refusal;
    outcome.toolStatus = 'invalid';
    // A final rowset refusal retires proposals on every resume. Keep the
    // declared status and native evidence, but judge no effects in batch either.
    if (outcome.toolEnvelope !== undefined)
      outcome.toolEnvelope = { ...outcome.toolEnvelope, effects: [], malformed: [] };
    capped = operations.capResults(tc.name, { result: refusal, modelResult: refusal });
  }
  const modelResult = capped.modelResult;
  execution.resultFinalizer?.assertFinalized();

  return {
    capped,
    modelResult,
    modelResultPlaced: !Object.is(placedValues.modelResult, rawModelResult),
    modelResultCapped,
    toolResultDisposition: delivery?.toolResultDisposition,
    toolSkillBody:
      landedSkillBody &&
      originalBody !== undefined &&
      typeof skillId === 'string' &&
      !execution.denied &&
      !execution.ceilingRefused
        ? recordSkillBody(
            skillId,
            originalBody,
            delivery?.toolResultDisposition === 'withheld' ? undefined : modelResult,
          )
        : undefined,
  };
}
