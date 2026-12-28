import { pausedScriptPrograms } from '../../../scripts/pausedScriptPrograms.js';
import { openHostReport, takeHostReport } from '../../../scripts/hostReport.js';
import { observeToolReturn, startInitialExecution } from './initialExecution.js';
import type { PreparedInitialArgumentAdmission } from './initialArgumentAdmission.js';
import type { buildCallStart } from './callStart.js';
import type { buildDispatchContext } from '../batch/dispatchContext.js';
import type { buildToolCatalogOperations } from './catalogOperations.js';
import type { CallArguments, CallExecution, CallResultCell } from '../contracts/callCells.js';
import type { buildToolCredentialsOperations } from './credentialsOperations.js';
import type { CallCredentialInput, CallArtifactInputs } from '../contracts/invocationInputs.js';
import type { buildToolContextOperations } from './contextOperations.js';
import type { buildToolProgressOperations } from '../observation/progressOperations.js';
import type { buildToolResourcesOperations } from './resourcesOperations.js';
import type { buildSearchCoverage } from '../../searchCoverage.js';
import type { buildToolScriptsOperations } from '../evidence/scriptsOperations.js';
import type { buildToolEffectsOperations } from '../routing/effectsOperations.js';
import type { buildToolCoverageOperations } from '../evidence/coverageOperations.js';
import type { buildToolSemanticsOperations } from '../evidence/semanticsOperations.js';
import type { buildToolLimitsOperations } from '../decorators/limitsOperations.js';
import type { buildToolIntegrityOperations } from '../evidence/integrityOperations.js';
import type { buildToolArtifactsOperations } from './artifactsOperations.js';
import type { InputsDispatch } from '../contracts/inputsDispatch.js';
import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../../types.js';
import { checkInvocationPauseComponent, commitInvocationPause } from './invocationPause.js';
import type { ToolCallsHandlerDeps } from '../contracts/handlerDeps.js';
import { allowedAtEntry } from '../access/askedArguments.js';
import { unknownToolResult } from '../helpers/dispatchRefusals.js';
import type { ToolArgs } from '../../../../../tools/runChain.js';
import { type CodeRunSlot, CODE_RUN_SLOT } from '../../../../codeRunnerTool.js';
import { reportingCredentials } from '../decorators/reportingCredentials.js';
import { requestEvidenceFor } from '../../../../../tools/requestEvidence.js';
import { mcpClientUseFor } from '../../../../../tools/mcpClientUse.js';
import {
  startNegativeCall,
  captureNegativeResult,
  keepNegativeResultOut,
} from '../../../negativeClaims/capture.js';
import {
  explainStatusOnlyNearMiss,
  unknownStatusOf,
  unknownStatusWarning,
} from '../../../../../semantics/toolEffects.js';
import { isPauseRequest } from '../../../../pause.js';
import { nestedToolWaitOf } from '../../../../nestedToolApproval.js';
import {
  bindInitialNestedTool,
  saveNestedToolWait,
  type NestedToolAdmission,
} from './nestedTool.js';
import { throwIfAborted } from '../../../../../lib/abort.js';
import { bindOuterCall } from '../../../innerCallOuter.js';
import { toolPauseData } from './toolPauseData.js';
import { classifyToolFailure } from './outcomeField.js';
import {
  validateInputDeclaration,
  stampInputRequest,
  repeatOf,
} from '../../../../../tools/inputRequest.js';
import type { DispatchCall } from '../contracts/batchCall.js';
import { captureToolReturn, readExecutedResult } from './readExecutedResult.js';
type CallStartFacts = ReturnType<ReturnType<typeof buildCallStart>['beginDispatchCall']>;
type DispatchContext = ReturnType<
  ReturnType<typeof buildDispatchContext>['prepareDispatchContext']
>;

interface InvokeInitialToolFrame {
  /** Ask the permission checker again. `false`: refused, and the call's cells say so. */
  readonly permissionCurrent: (args: ToolArgs) => Promise<boolean>;
  readonly argumentAdmission: PreparedInitialArgumentAdmission | undefined;
  readonly tool: CallStartFacts['tool'];
  readonly resolved: CallStartFacts['resolved'];
  readonly tc: DispatchCall;
  readonly dispatchRoster: ReturnType<typeof buildToolCatalogOperations>['dispatchRoster'];
  readonly noteOffWire: ReturnType<typeof buildToolCatalogOperations>['noteOffWire'];
  readonly iteration: number;
  readonly callArguments: CallArguments;
  readonly env: DispatchContext['env'];
  readonly credentialsIn: ReturnType<typeof buildToolCredentialsOperations>['credentialsIn'];
  readonly emitSecurity: CallStartFacts['emitSecurity'];
  readonly hasCredentials: boolean;
  readonly authorization: CallCredentialInput;
  readonly toolArtifacts: ReturnType<typeof buildToolContextOperations>['toolArtifacts'];
  readonly wanted: CallArtifactInputs;
  readonly toolProgress: ReturnType<typeof buildToolProgressOperations>['toolProgress'];
  readonly sessionContext: ReturnType<typeof buildToolResourcesOperations>['sessionContext'];
  readonly toolDispatchCtx: ReturnType<typeof buildToolContextOperations>['toolDispatchCtx'];
  readonly historyForCallbacks: CallStartFacts['historyForCallbacks'];
  readonly searchFunnel: ReturnType<typeof buildSearchCoverage>;
  readonly execution: CallExecution;
  readonly runFactsOf: ReturnType<typeof buildToolResourcesOperations>['runFactsOf'];
  readonly programOfCall: ReturnType<typeof buildToolScriptsOperations>['programOfCall'];
  readonly outcome: CallResultCell;
  readonly takeCodeRun: ReturnType<typeof buildToolScriptsOperations>['takeCodeRun'];
  readonly warnEffect: ReturnType<typeof buildToolEffectsOperations>['warnEffect'];
  readonly declareCoverage: ReturnType<typeof buildToolCoverageOperations>['declareCoverage'];
  readonly declareSemantics: ReturnType<typeof buildToolSemanticsOperations>['declareSemantics'];
  readonly refuseOverCeiling: ReturnType<typeof buildToolLimitsOperations>['refuseOverCeiling'];
  readonly judgeColumns: ReturnType<typeof buildToolIntegrityOperations>['judgeColumns'];
  readonly endCall: ReturnType<typeof buildToolResourcesOperations>['endCall'];
  readonly oneQuestionAsked: boolean;
  readonly assertComponentDeliverable: ReturnType<
    typeof buildToolArtifactsOperations
  >['assertComponentDeliverable'];
  readonly newHistory: DispatchContext['newHistory'];
  readonly startMs: CallStartFacts['startMs'];
  readonly declareRaisedAbsence: ReturnType<
    typeof buildToolCoverageOperations
  >['declareRaisedAbsence'];
  readonly fileScript: ReturnType<typeof buildToolScriptsOperations>['fileScript'];
  readonly proposedProgram: CallStartFacts['proposedProgram'];
  readonly askedLayer: InputsDispatch | undefined;
  readonly resolution: ReturnType<ReturnType<InputsDispatch['resolutionsFor']>['get']>;
}

/** Existing initialInvocation body; original guard and native pause return stay with the handler. */
export async function invokeInitialTool(
  scope: TypedScope<AgentState>,
  deps: Pick<
    ToolCallsHandlerDeps,
    | 'time'
    | 'negativeClaimsArmed'
    | 'answeredAsk'
    | 'sourceEvidenceConfig'
    | 'currentRun'
    | 'isRunRetired'
    | 'answerLayer'
  > &
    NestedToolAdmission,
  frame: InvokeInitialToolFrame,
) {
  const entry = { entered: false };
  const declarationCall = {
    toolName: frame.tc.name,
    toolCallId: frame.tc.id,
    iteration: frame.iteration,
    callOccurrenceKey: frame.tc.callOccurrenceKey,
  };
  try {
    // The two refusals share one door: a name nothing holds, and a name whose offered party cannot
    // answer (9.92.0). Both land as an errored tool result the model reads, on the same path.
    if (!frame.tool) {
      throw new Error(
        frame.resolved.refusal ?? unknownToolResult(frame.tc.name, frame.dispatchRoster(scope)),
      );
    }
    frame.noteOffWire(scope, frame.resolved, {
      toolName: frame.tc.name,
      toolCallId: frame.tc.id,
      iteration: frame.iteration,
    });
    // The time layer's dispatch moment — just before the tool runs.
    // A look-back the clock drifted past is redrawn here (§ 7.4) — `callArgs`
    // carries what the tool ran with, so the note and the results layer read it.
    const dispatched =
      deps.time !== undefined
        ? (await import('../../timeLayer.js')).timeAtDispatch(
            scope,
            declarationCall,
            frame.iteration,
            frame.tool,
            frame.callArguments.callArgs,
            deps.time.appZone,
          )
        : undefined;
    const callTime = dispatched?.context;
    if (dispatched !== undefined) {
      frame.callArguments.callArgs = dispatched.args as ToolArgs;
      // The record's copy gets the same redraw, so `tool_end.changedArgKeys` names the keys the tool ran
      // with (`dispatchCall.ts` re-judges it). A fresh object when redrawn, which the tool is never handed.
      frame.callArguments.chainedArgs = dispatched.redraw(
        frame.callArguments.chainedArgs,
      ) as ToolArgs;
    }
    const codeRunSlot: CodeRunSlot = {};
    const binding = bindOuterCall(frame.execution);
    const session = frame.sessionContext(scope, frame.tc.name, frame.tc.id);
    const executionContext = {
      [CODE_RUN_SLOT]: codeRunSlot,
      toolCallId: frame.tc.id,
      iteration: frame.iteration,
      ...(callTime !== undefined && { time: callTime }),
      ...(frame.env.signal && { signal: frame.env.signal }),
      credentials: reportingCredentials(
        frame.credentialsIn(scope, frame.tool.needs?.credential),
        frame.emitSecurity,
        frame.tc.name,
      ),
      hasCredentials: frame.hasCredentials,
      ...(frame.authorization.resolvedCredential && {
        credential: frame.authorization.resolvedCredential,
      }),
      ...frame.toolArtifacts(
        scope,
        frame.tc.name,
        frame.tc.id,
        frame.execution.resultFinalizer?.needsPublications,
        frame.tc.callOccurrenceKey,
        binding,
        frame.execution,
        session.registerPointerCleanup,
      ),
      ...(frame.wanted.wantedMeta !== undefined && { wanted: frame.wanted.wantedMeta }),
      ...frame.toolProgress(scope, {
        toolName: frame.tc.name,
        toolCallId: frame.tc.id,
        iteration: frame.iteration,
      }),
      ...requestEvidenceFor(scope, declarationCall),
      ...mcpClientUseFor(scope, { toolCallId: frame.tc.id }),
      ...frame.toolDispatchCtx(
        scope,
        session.context,
        {
          ...declarationCall,
          initialCall: { proposal: frame.tc, tool: frame.tool },
          history: frame.historyForCallbacks,
          binding,
        },
        frame.env.signal,
      ),
    };
    // `Tool.search`: the result identity is reserved and the dispatch
    // instant taken just BEFORE the call runs (the row's address,
    // never the provider's call id; a relative window's clock).
    bindInitialNestedTool(
      scope,
      deps,
      frame.tc,
      frame.tool,
      executionContext,
      frame.oneQuestionAsked,
    );
    if (
      (frame.wanted.permissionCurrent && !(await frame.wanted.permissionCurrent())) ||
      (frame.wanted.ownerCurrent && !frame.wanted.ownerCurrent())
    ) {
      frame.outcome.error = true;
      frame.outcome.result = 'This pointer could not be authorized for tool entry.';
      return undefined;
    }
    if (frame.execution.waitedSincePermission) {
      if (!(await allowedAtEntry(frame.tool, frame))) return undefined;
      throwIfAborted(frame.env.signal);
    }
    const searchDispatch = frame.searchFunnel.dispatch(scope, frame.tool, callTime);
    frame.execution.negativeDispatch =
      deps.negativeClaimsArmed === true
        ? startNegativeCall(scope, {
            tool: frame.tool,
            party: frame.resolved.party,
            args: frame.callArguments.callArgs,
            ...declarationCall,
            runId: frame.runFactsOf(scope)?.runId,
            dispatch: searchDispatch,
            context: executionContext,
          })
        : undefined;
    frame.execution.resultFinalizer?.entered(
      executionContext,
      frame.callArguments.callArgs,
      frame.execution.negativeDispatch?.resultId ?? searchDispatch?.resultId,
    );
    if (frame.argumentAdmission === undefined) frame.execution.executed = true;
    const { callArgs } = frame.callArguments;
    frame.execution.submittedProgram = frame.programOfCall(frame.tool, callArgs);
    if (typeof frame.execution.submittedProgram === 'string') openHostReport(codeRunSlot, binding);
    let returned = false;
    let declaredFailure: ReturnType<typeof captureToolReturn>['declaredFailure'];
    try {
      const { result, dispatch, startedAt, startedMonotonic } = startInitialExecution(
        scope,
        frame.tool,
        frame,
        executionContext,
        entry,
      );
      frame.outcome.result = await result;
      returned = true;
      const captured = captureToolReturn(
        frame.outcome.result,
        startedAt,
        startedMonotonic,
        dispatch,
      );
      frame.outcome.result = captured.result;
      declaredFailure = captured.declaredFailure;
      if (!declaredFailure) observeToolReturn(scope, frame.tc, captured.result);
      frame.execution.resultFinalizer?.captureReturned?.(frame.outcome.result);
    } finally {
      // Keep the verdict of an admission already in flight before landing a result or pause.
      await binding.close(frame.env.signal);
      const hostReport = takeHostReport(codeRunSlot);
      if (hostReport !== undefined) frame.execution.hostReport = hostReport;
      if (entry.entered || frame.argumentAdmission === undefined)
        frame.execution.toolResultExecution = returned ? 'returned' : 'threw';
      if (binding.halt !== undefined) frame.execution.haltContext ??= { ...binding.halt };
    }
    throwIfAborted(frame.env.signal);
    frame.execution.resultFinalizer?.returned();
    if (frame.execution.negativeDispatch !== undefined)
      frame.outcome.result = captureNegativeResult(
        scope,
        frame.execution.negativeDispatch,
        frame.outcome.result,
        frame.tool,
      );
    // Export only the native runner's shape, keyed to this dispatch.
    frame.execution.ranCode = frame.takeCodeRun(scope, frame.tool, codeRunSlot, {
      toolName: frame.tc.name,
      toolCallId: frame.tc.id,
      takeListed: true,
      callOccurrenceKey: frame.tc.callOccurrenceKey,
    });
    // The typed effects channel (9.19.0): a recognized envelope is
    // unwrapped HERE, at the one boundary the raw return crosses —
    // everything downstream (governance rules, the cap, history,
    // `tool_end`) sees the CONTENT, exactly what a bare return
    // would have shown. The effects are judged below, after the
    // gates, in call order.
    const envelope = readExecutedResult(
      frame.tool,
      frame.outcome.result,
      codeRunSlot,
      declaredFailure,
    );
    if (envelope !== undefined) {
      frame.outcome.toolEnvelope = envelope;
      frame.outcome.result = envelope.content;
      frame.outcome.toolStatus = envelope.status;
    } else {
      // A status-only shape missing its `effects: []` marker is
      // DATA (bytes unchanged) — but never silently: name the
      // dropped marker in dev mode.
      const nearMiss = explainStatusOnlyNearMiss(frame.outcome.result);
      if (nearMiss !== undefined) frame.warnEffect(frame.tc.name, nearMiss);
      // An envelope in every way but an unknown status word is data too;
      // the word is kept for the procedure step, which tells it.
      frame.outcome.unknownStatus = unknownStatusOf(frame.outcome.result);
      if (frame.outcome.unknownStatus !== undefined)
        frame.warnEffect(frame.tc.name, unknownStatusWarning(frame.outcome.unknownStatus));
    }
    // Coverage (this release), on the UNWRAPPED content and before
    // the ceiling — the boundary a tool declared is not the channel
    // that can overflow. A tool that spelled its own status keeps
    // it; otherwise an absence names the delivered outcome, so an
    // `onToolStatus` edge can route "we looked and there was
    // nothing" somewhere other than "the call broke".
    // `Tool.search` — the coverage composed from the declaration and
    // the arguments the call ran with, BEFORE everything that reads
    // the value: the composed absence is what the model is served.
    const searched = frame.searchFunnel.compose(
      scope,
      {
        call: { toolName: frame.tc.name, toolCallId: frame.tc.id, iteration: frame.iteration },
        tool: frame.tool,
        ...(frame.resolved.party !== undefined && { party: frame.resolved.party }),
        args:
          frame.execution.negativeDispatch?.args ??
          (frame.callArguments.callArgs as Readonly<Record<string, unknown>>),
        ...(searchDispatch !== undefined && { dispatch: searchDispatch }),
        ...(frame.outcome.toolStatus !== undefined && { status: frame.outcome.toolStatus }),
      },
      frame.outcome.result,
    );
    if (searched !== undefined) frame.outcome.result = searched.value;
    const coverageStatus = frame.declareCoverage(
      scope,
      declarationCall,
      frame.outcome.result,
      searched?.reading,
    );
    if (frame.outcome.toolStatus === undefined) frame.outcome.toolStatus = coverageStatus;
    // The semantic envelope (9.53.0), on the unwrapped content and
    // AFTER coverage (whose funnel absorbs the envelope's own
    // `coverage` field), BEFORE the ceiling (which must measure
    // what the model will actually read, and must not silently
    // delete grain/provenance — they are already on the record by
    // the time it fires). Everything downstream — governance, the
    // cap, history, `tool_end` — sees the compact projection; the
    // full envelope rides `tools.semantics_declared`.
    const semanticView = frame.declareSemantics(scope, declarationCall, frame.outcome.result);
    if (semanticView !== undefined) frame.outcome.result = semanticView;
    // The tool's own refusing ceiling (9.20.0) — at the execute
    // boundary, BEFORE the gates and the after-tool chain, so
    // governance and the agent-level cap compose over what the
    // model will actually read (the read_skill-gate precedent).
    // A recognized envelope's DECLARED effects (`toolEnvelope`)
    // are still judged below — the effects channel is not the
    // channel that overflowed; the delivered status becomes
    // 'invalid' so `onToolStatus` edges can route the overflow
    // (the declared one rides the `result_refused` event).
    const overflowRefusal = frame.refuseOverCeiling(
      scope,
      { toolName: frame.tc.name, toolCallId: frame.tc.id, iteration: frame.iteration },
      frame.tool,
      frame.outcome.result,
      frame.outcome.toolStatus,
    );
    if (overflowRefusal !== undefined) {
      if (frame.execution.negativeDispatch !== undefined)
        keepNegativeResultOut(scope, frame.execution.negativeDispatch.resultId);
      frame.execution.ceilingRefused = true;
      frame.execution.withheldOverCeiling = true;
      frame.outcome.result = overflowRefusal;
      frame.outcome.toolStatus = 'invalid';
    } else {
      // The column-type contract (9.78.0) — the main batch-loop
      // door, one step after the ceiling. Only when the payload
      // survived it: rows nobody will read have no columns worth
      // arguing about.
      const columnRefusal = frame.judgeColumns(scope, declarationCall, frame.outcome.result);
      if (columnRefusal !== undefined) {
        if (frame.execution.negativeDispatch !== undefined)
          keepNegativeResultOut(scope, frame.execution.negativeDispatch.resultId);
        frame.execution.ceilingRefused = true;
        frame.outcome.result = columnRefusal;
        frame.outcome.toolStatus = 'invalid';
      }
    }
    await frame.endCall(scope);
  } catch (err) {
    frame.execution.resultFinalizer?.withheld();
    if (frame.env.signal?.aborted) {
      await frame.endCall(scope).catch(() => undefined);
      throwIfAborted(frame.env.signal);
    }
    // Set when a raise declared a miss the door could not file:
    // the call then errors with this text and does not pause.
    let raisedMissError: string | undefined;
    const halt = frame.execution.haltContext;
    const innerHalt = halt?.call === undefined ? undefined : halt;
    const paused = isPauseRequest(err);
    // In a batch whose one human question was the inputs layer's ask
    // (`oneQuestionAsked`), the tool's own pause cannot be given: the
    // call settles as an error below, with the refusal sentence.
    if (innerHalt === undefined && paused && !frame.oneQuestionAsked) {
      const delivery = checkInvocationPauseComponent(
        scope,
        frame.tc.name,
        err.data,
        frame.assertComponentDeliverable,
      );
      if (delivery !== undefined) await delivery;
      const declaration =
        typeof err.data === 'object' && err.data !== null
          ? (err.data as { inputRequest?: unknown }).inputRequest
          : undefined;
      // A lookup that pauses still declares what it looked at
      // (9.114.0): the miss it is asking about is filed HERE, the
      // raise site, FIRST — the one moment the declaration's
      // `absence` is read. So a declaration that CARRIES one is
      // judged before anything is written for the pause, and a miss
      // the door cannot file errors the call below, as the same value
      // returned would, with nothing written for a pause. A MALFORMED
      // declaration still leaves the committed record it always left,
      // whether or not it carried `absence`: its error leaves the
      // stage only after the pause writes are made, so a hand-raised
      // request (a `pauseHere`/`askHuman` that never went through
      // `requestInput`) fails with the in-flight batch on the record.
      // `null` is the field omitted (`inputRequest.ts` ·
      // `validateInputDeclaration`).
      //
      const writePause = () =>
        commitInvocationPause(
          scope,
          frame.tc,
          frame.startMs,
          frame.callArguments.callArgs,
          frame.newHistory,
          frame.execution.negativeDispatch?.resultId,
        );
      const nested = nestedToolWaitOf(err);
      if (nested !== undefined) {
        saveNestedToolWait(scope, nested);
        writePause();
        return nested.question;
      }
      const carriesAbsence =
        typeof declaration === 'object' &&
        declaration !== null &&
        (declaration as { absence?: unknown }).absence != null;
      let declared: ReturnType<typeof validateInputDeclaration> | undefined;
      if (carriesAbsence) {
        try {
          declared = validateInputDeclaration(declaration);
        } catch (invalid) {
          writePause();
          throw invalid;
        }
      }
      raisedMissError =
        declared?.absence === undefined
          ? undefined
          : frame.declareRaisedAbsence(
              scope,
              declarationCall,
              frame.callArguments.callArgs,
              declared.absence,
              frame.newHistory,
            );
      if (raisedMissError === undefined) {
        // Keep the open call's resources until the person answers.
        writePause();
        // Use the program captured before the tool could edit its arguments.
        const pausedDispatch = frame.fileScript(scope, {
          tool: frame.tool,
          toolName: frame.tc.name,
          toolCallId: frame.tc.id,
          iteration: frame.iteration,
          proposed: frame.proposedProgram,
          submitted: frame.execution.submittedProgram,
          settlement: 'not-entered',
          paused: true,
        });
        // A human answer settles the original dispatch without another execution.
        if (pausedDispatch !== undefined) {
          scope.pausedScriptPrograms = pausedScriptPrograms(
            scope,
            frame.proposedProgram,
            frame.execution.submittedProgram,
            pausedDispatch,
            frame.tc.callOccurrenceKey,
            frame.execution.hostReport,
          );
        }
        const stamped =
          declaration === undefined ? undefined : declared ?? validateInputDeclaration(declaration);
        const awaitingInput =
          stamped === undefined
            ? undefined
            : stampInputRequest(
                stamped,
                `${frame.runFactsOf(scope)?.runId ?? scope.turnStartMs}:${frame.tc.id}`,
                {
                  originalRequest: scope.userMessage,
                  toolCallId: frame.tc.id,
                  ...(scope.currentSkillId !== undefined && {
                    skillId: scope.currentSkillId,
                  }),
                  ...(scope.turnRoute?.offered !== undefined && {
                    offeredSkillIds: [...scope.turnRoute.offered],
                  }),
                },
                // A re-ask of the ask this run's resume answered is
                // never silent: the count, and the previous
                // answer as the record holds it — facts, no reason.
                repeatOf(stamped, deps.answeredAsk?.(), frame.newHistory),
              );
        // Returning a defined value triggers footprintjs pause —
        // the returned object becomes the checkpoint's pauseData.
        return awaitingInput !== undefined
          ? {
              toolCallId: frame.tc.id,
              toolName: frame.tc.name,
              question: awaitingInput.question,
              awaitingInput,
            }
          : toolPauseData(frame.tc, err.data);
      }
    }
    // A tool that threw still RAN, and may have opened the thing it
    // was about to close. A raise whose miss could not be filed is
    // settled here too — the returned path's error, not a pause.
    await frame.endCall(scope);
    frame.outcome.error = true;
    // A return refused by validation contributes neither its envelope nor its status.
    frame.outcome.toolEnvelope = undefined;
    frame.outcome.toolStatus = undefined;
    frame.execution.executeThrew = frame.execution.executed;
    if (
      entry.entered &&
      frame.execution.toolResultExecution === 'threw' &&
      !paused &&
      halt === undefined
    ) {
      const category = classifyToolFailure(err, deps.answerLayer);
      if (category !== undefined) frame.execution.toolFailureCategory = category;
    }
    frame.outcome.result =
      (innerHalt !== undefined && paused ? innerHalt.tellLLM : undefined) ??
      raisedMissError ??
      (frame.askedLayer !== undefined && paused
        ? // Reached only in the batch that asked (a pause anywhere
          // else returned above, or set `raisedMissError`): the
          // answers the call carried are kept for its next proposal.
          frame.askedLayer.secondPauseRefusal(frame.tc.name, 'tool-pause') +
          frame.askedLayer.keptNote(
            scope,
            frame.tc.name,
            frame.resolution,
            frame.tool,
            frame.callArguments.callArgs,
          )
        : err instanceof Error
        ? err.message
        : String(err));
  }
  return undefined;
}
