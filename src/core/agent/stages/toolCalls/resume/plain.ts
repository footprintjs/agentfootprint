import { recordServedLimits } from '../../../honesty/libraryResultLimits.js';
import { callOccurrenceField } from '../../../../../lib/callOccurrence.js';
import type { ToolResourcesOperations } from '../contracts/operations/resources.js';
import type { ToolCallsHandlerDeps } from '../contracts/handlerDeps.js';
import { negativeReturnSnapshot, reportsNoRead } from '../../../negativeClaims/overclaims.js';
import { pageResultOf } from '../../../../resumeToolResult.js';
import {
  outcomeField,
  reportedStatusField,
  toolResultExecutionField,
} from '../execution/outcomeField.js';
import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../../types.js';
import { commitSettledToolHistory } from '../../../honesty/settledToolCalls.js';
import { PauseAnswerRequiredError } from '../../../../pause.js';
import { argsForPausedCall } from '../batch/paused.js';
import {
  captureNegativeRefusal,
  keepNegativeResultOut,
  pausedNegativeResultId,
} from '../../../negativeClaims/capture.js';
import type { LLMMessage } from '../../../../../provider-contract/types.js';
import { safeStringify } from '../../../validators.js';
import { isAnswerTo } from '../../../../../tools/typedAnswer.js';
import { appendBatchResult } from '../batch/settle.js';
import { judgeLanded } from '../evidence/judgeLanded.js';
import { typedEmit } from '../../../../../recorders/core/typedEmit.js';
import type { ResumeResultFrame } from '../contracts/resumeFrames.js';
import type { ToolCatalogOperations } from '../contracts/operations/catalog.js';
import type { ToolMiddlewareOperations } from '../contracts/operations/middleware.js';
import type { ToolArtifactsOperations } from '../contracts/operations/artifacts.js';
import type { ToolIntegrityOperations } from '../contracts/operations/integrity.js';
import type { ToolLimitsOperations } from '../contracts/operations/limits.js';
import type { ToolStepsOperations } from '../contracts/operations/steps.js';
import type { ToolSettlementOperations } from '../contracts/operations/settlement.js';
import type { ToolScriptsOperations } from '../contracts/operations/scripts.js';
import type { ToolObservationsOperations } from '../contracts/operations/observations.js';
import { innerCallsFieldOf } from '../../../innerToolCalls.js';

interface ResumePlainLinks {
  readonly endCall: ToolResourcesOperations['endCall'];
  readonly lookupTool: ToolCatalogOperations['lookupTool'];
  readonly peelsReserved: ToolCatalogOperations['peelsReserved'];
  readonly afterMoment: ToolMiddlewareOperations['afterMoment'];
  readonly placeResults: ToolArtifactsOperations['placeResults'];
  readonly refuseOverCeiling: ToolLimitsOperations['refuseOverCeiling'];
  readonly judgeColumns: ToolIntegrityOperations['judgeColumns'];
  readonly capResults: ToolLimitsOperations['capResults'];
  readonly applyStepReturn: ToolStepsOperations['applyStepReturn'];
  readonly settleBatch: ToolSettlementOperations['settleBatch'];
  readonly turnStampOf: ToolCatalogOperations['turnStampOf'];
  readonly fileResumedScript: ToolScriptsOperations['fileResumedScript'];
  readonly emitToolEnd: ToolObservationsOperations['emitToolEnd'];
  readonly bracketSettled: ToolSettlementOperations['bracketSettled'];
}

/** Compose only the existing plain resume door and its original landing order. */
export function buildResumePlain(
  deps: Pick<
    ToolCallsHandlerDeps,
    | 'inputsLayer'
    | 'answerLayer'
    | 'resources'
    | 'negativeClaimsArmed'
    | 'stepPlanFor'
    | 'findingsJudge'
    | 'answeredAsk'
  >,
  links: ResumePlainLinks,
) {
  const resumePlain = async (
    scope: TypedScope<AgentState>,
    frame: ResumeResultFrame,
  ): Promise<void> => {
    const { input, toolName, toolCallId, startMs } = frame;
    const occurrence = callOccurrenceField(frame.callOccurrenceKey);

    // ── The `pauseHere` / `askHuman` path ────────────────────────────
    // Reached when none of the three decision pauses above claimed this
    // resume: a tool called `pauseHere()` / `askHuman()` from inside its own
    // `execute`, and the value the consumer supplies IS that tool's result —
    // this handler's contract since it was written.
    //
    // Which is why the after-tool moment runs here too (8.13.0). The tool RAN:
    // `pauseHere` throws from inside `execute`, so it started and may have done
    // half its work — the case `ToolResultContext.error` was written for. Its
    // before-tool chain already walked in the loop, so skipping the after half
    // left the ledger with an opening row and no closing one, and left every
    // `onToolResult` rule — redaction first among them — unapplied to the one
    // value a PERSON typed.
    // A pause of this kind exists to collect a value, and the value BECOMES
    // the tool's result. Resuming with nothing has two live readings — "the
    // person gave no answer" and "just carry on" — and the library does not
    // get to pick. Before 8.18.0 it picked the worst one silently: the
    // undefined answer became `content: undefined` on a `role: 'tool'`
    // message and the next turn died in the messages slot with an anonymous
    // TypeError. Refused here, at the top of the branch, so no middleware has
    // been told about a result that does not exist and the checkpoint is
    // still good — answer it and resume again.
    if (input === undefined) {
      throw new PauseAnswerRequiredError({ toolName, toolCallId });
    }
    if (frame.answerRecorded !== true) deps.resources?.answer.record();
    const iteration = scope.iteration as number;
    const env = scope.$getEnv();
    const tool = links.lookupTool(toolName);
    // Peeled under the arm unless the tool owns the name — the same rule as
    // `peelCall` on the dispatch side, asked of the same tool.
    const args = argsForPausedCall(
      scope,
      toolCallId,
      links.peelsReserved(tool),
      frame.callOccurrenceKey,
    );
    // A page can declare status only through the host's explicit opt-in.
    // As on direct dispatch, a reported failure is a return, not a throw.
    const page = pageResultOf(input);
    const negativeResultId =
      deps.negativeClaimsArmed === true ? pausedNegativeResultId(scope) : undefined;
    // Only the original declaration can identify the refusing call. A later
    // policy replacement or limit notice cannot supply that evidence.
    if (page && negativeResultId !== undefined && reportsNoRead(page.status)) {
      const { copy, keptOut } = negativeReturnSnapshot(scope, { ...page, effects: [] });
      if (keptOut) keepNegativeResultOut(scope, negativeResultId);
      else captureNegativeRefusal(scope, toolName, copy.content, args, negativeResultId);
    }
    const call = { toolName, toolCallId, iteration, ...occurrence };
    const overflow = page && links.refuseOverCeiling(scope, call, tool, page.content, page.status);
    const refusal = overflow ?? (page && links.judgeColumns(scope, call, page.content));
    if (refusal !== undefined && negativeResultId !== undefined) {
      keepNegativeResultOut(scope, negativeResultId);
    }
    const result = refusal ?? (page ? page.content : input);
    const status = refusal === undefined ? page?.status : 'invalid';
    const declaration = status === undefined ? {} : { status };
    const settled = { ran: true, clean: refusal === undefined, ...declaration };
    const { modelResult: rawPauseResult, toolResultDisposition } = await links.afterMoment(scope, {
      returned: settled.clean,
      ...occurrence,
      ...(tool && { tool }),
      toolName,
      toolCallId,
      iteration,
      args,
      result,
      negativeResultId,
      history: [...(scope.history as readonly LLMMessage[])],
      ...(scope.runIdentity && {
        identity: scope.runIdentity as {
          tenant?: string;
          principal?: string;
          conversationId: string;
        },
      }),
      ...(env.signal && { signal: env.signal }),
    });
    // A person's answer is measured too. The cap is about what one turn can
    // afford to carry, and a pasted transcript costs a window exactly as much
    // as a tool's rows do — which is also why PLACEMENT judges it: the
    // handler's contract makes the answer the tool's result, so a pasted
    // 500KB transcript is checked in as `tool-result/<tool>` and the model
    // routes the ticket.
    const pausePlaced = await links.placeResults(
      scope,
      { toolName, toolCallId, iteration, ...occurrence },
      { result, modelResult: rawPauseResult },
      settled.clean,
    );
    const pauseCapped = links.capResults(toolName, pausePlaced);
    const modelResult = pauseCapped.modelResult;
    let resultStr = typeof modelResult === 'string' ? modelResult : safeStringify(modelResult);
    // Step boundary (9.18.0) — THE HITL step ("ask a human, then export"):
    // the tool paused mid-step and the person's answer IS its result, so the
    // step is decided here at the same boundary it would have been inline,
    // by the same rule (`stepOutcomeOf`). Ordinary answers still declare no status.
    if (deps.stepPlanFor) {
      resultStr = links.applyStepReturn(
        scope,
        { toolName, toolCallId, iteration, ...occurrence, settled },
        resultStr,
      );
    }
    // The library's mark on a person's typed answer: stamped only when THIS
    // run's `Agent.resume` accepted the answer to the ask this run raised
    // (`answeredAsk`) and the value handed here is that answer. Every other
    // value this door lands (an `askHuman` reply, a page's frontend-tool
    // result, a string shaped like an answer) is the tool's result and lands
    // unmarked. See `tools/typedAnswer.ts`.
    const answered = deps.answeredAsk?.();
    const answersAsk =
      answered !== undefined && isAnswerTo(input, answered.requestId)
        ? { requestId: answered.requestId }
        : undefined;
    // The batch settlement (9.113.0) — the door a `requestInput` answer
    // comes back through, and the one most likely to meet a batch: a tool
    // that asks a person mid-lookup, batched with the lookups after it.
    const pauseSettlement = links.settleBatch(
      [
        ...(scope.history as readonly LLMMessage[]),
        {
          role: 'tool',
          content: resultStr,
          toolCallId,
          toolName,
          ...occurrence,
          ...outcomeField(settled),
          ...reportedStatusField(settled),
          ...toolResultExecutionField(
            deps.answerLayer,
            'returned',
            !settled.clean || !Object.is(modelResult, pausePlaced.modelResult),
          ),
          ...(toolResultDisposition !== undefined && { toolResultDisposition }),
          ...(answersAsk !== undefined && { answersAsk }),
          ...innerCallsFieldOf(scope, toolCallId, iteration),
        },
      ],
      { toolName, toolCallId, ...occurrence },
    );
    const newHistory = pauseSettlement.history;
    commitSettledToolHistory(scope, newHistory);
    // Drives `on-tool-return` triggers, same as every other dispatch path.
    scope.lastToolResult = { toolName, result: resultStr, ...declaration };
    appendBatchResult(scope, {
      toolName,
      result: resultStr,
      toolCallId,
      ...occurrence,
      ...declaration,
    });
    // The person's answer IS the tool's result (the handler's contract
    // above), so it ran by definition.
    await judgeLanded(
      scope,
      deps.findingsJudge,
      true,
      { toolName, result: resultStr, toolCallId, ...occurrence },
      iteration,
      links.turnStampOf(scope),
    );

    // The tool asked a person from inside `execute`, and the answer IS its
    // result (the handler's contract): the call returned, and no runner
    // reported an execution — `returned`, never `completed`.
    links.fileResumedScript(scope, {
      toolName,
      toolCallId,
      iteration,
      carried: args,
      entered: true,
      seen: overflow === undefined ? occurrence : { ...occurrence, overCeiling: true },
    });
    recordServedLimits(
      scope,
      { toolName, toolCallId, ...occurrence },
      settled.clean,
      toolResultDisposition,
      pauseCapped.cut,
    );
    links.emitToolEnd(
      scope,
      toolName,
      {
        toolCallId,
        ...occurrence,
        // The REAL value the pause returned, not what a rule let the model read
        // — the same split the other four paths keep. Capped when a ceiling is
        // configured, because the marker IS the result on every channel.
        result: pauseCapped.result,
        ...declaration,
        durationMs: Date.now() - startMs,
        ...(pauseCapped.modelResult !== pauseCapped.result && {
          modelResult: pauseCapped.modelResult,
        }),
      },
      true,
      page?.status,
      negativeResultId,
      page ? args : undefined,
    );
    links.bracketSettled(scope, pauseSettlement);
    typedEmit(scope, 'agentfootprint.agent.iteration_end', {
      turnIndex: 0,
      iterIndex: iteration,
      // The brackets this leg closed — see the ask path's twin.
      toolCallCount: 1 + pauseSettlement.settled.length,
      // Plain local array — see the matching note on the execute path.
      history: newHistory,
    });
    if (deps.inputsLayer === true) scope.argumentAsk = undefined;
    scope.iteration = iteration + 1;
    // Clear pause checkpoint fields.
    await links.endCall(scope);
    scope.pausedToolCallId = '';
    scope.pausedToolName = '';
    scope.pausedToolStartMs = 0;
    scope.pausedToolArgs = undefined;
  };
  return { resumePlain };
}
