import { admitDeclaredToolFailure } from '../../../honesty/declaredToolDispatch.js';
import { recordServedLimits } from '../../../honesty/libraryResultLimits.js';
import { callOccurrenceField } from '../../../../../lib/callOccurrence.js';
import { finalizeResumedResult } from '../../../resultRowsets/resumed.js';
import type { ToolResourcesOperations } from '../contracts/operations/resources.js';
import { buildToolResolver } from '../../toolResolver.js';
import type { ToolCallsHandlerDeps } from '../contracts/handlerDeps.js';
import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../../types.js';
import { commitSettledToolHistory } from '../../../honesty/settledToolCalls.js';
import type { ToolParty } from '../../../../slots/buildToolsSlot.js';
import type { ResumedCallFacts, TransitionBatchState } from '../contracts/callFacts.js';
import type { LLMMessage } from '../../../../../provider-contract/types.js';
import { safeStringify } from '../../../validators.js';
import { serveNegativeHandle } from '../../../negativeClaims/capture.js';
import { appendBatchResult, missingResultFields } from '../batch/settle.js';
import { judgeLanded } from '../evidence/judgeLanded.js';
import type { DispatchSettlement } from '../../../../../semantics/toolOutcome.js';
import {
  outcomeField,
  reportedStatusField,
  toolFailureCategoryField,
  toolResultExecutionField,
} from '../execution/outcomeField.js';
import { typedEmit } from '../../../../../recorders/core/typedEmit.js';
import type { ResumeSignInFrame } from '../contracts/resumeFrames.js';
import type {
  ResumedCallResult,
  ResumedInvocation,
} from '../contracts/operations/resumedInvocation.js';
import type { SignInDeclined } from './answerOnce.js';
import type { ToolMiddlewareOperations } from '../contracts/operations/middleware.js';
import type { ToolArtifactsOperations } from '../contracts/operations/artifacts.js';
import type { ToolLimitsOperations } from '../contracts/operations/limits.js';
import type { ToolStepsOperations } from '../contracts/operations/steps.js';
import type { ToolEffectsOperations } from '../contracts/operations/effects.js';
import type { ToolSettlementOperations } from '../contracts/operations/settlement.js';
import type { ToolCatalogOperations } from '../contracts/operations/catalog.js';
import type { ToolScriptsOperations } from '../contracts/operations/scripts.js';
import type { ToolObservationsOperations } from '../contracts/operations/observations.js';
import { sourceEvidenceHaltOf } from '../../../sourceEvidence/permissions.js';
import { innerCallsFieldOf } from '../../../innerToolCalls.js';
import { haltResumedCall } from '../routing/policyHalt.js';
import { takeArguments } from '../../../innerCallArguments.js';

interface ResumeCredentialLinks {
  readonly endCall: ToolResourcesOperations['endCall'];
  readonly resolveTool: ReturnType<typeof buildToolResolver>;
  readonly resolveCredentialAndExecute: ResumedInvocation['resolveCredentialAndExecute'];
  /** The person will not sign in: use the pause up, and say what the model reads (`answerOnce.ts`). */
  readonly decline: (
    scope: TypedScope<AgentState>,
    declined: SignInDeclined,
  ) => Promise<ResumedCallResult>;
  /** The call is over, run or not: what becomes of the saved pause as the run goes on (`answerOnce.ts`). */
  readonly goOn: (scope: TypedScope<AgentState>) => Promise<void>;
  readonly afterMoment: ToolMiddlewareOperations['afterMoment'];
  readonly placeResults: ToolArtifactsOperations['placeResults'];
  readonly capResults: ToolLimitsOperations['capResults'];
  readonly applyStepReturn: ToolStepsOperations['applyStepReturn'];
  readonly applyToolEffects: ToolEffectsOperations['applyToolEffects'];
  readonly emitTransitionConflict: ToolEffectsOperations['emitTransitionConflict'];
  readonly settleBatch: ToolSettlementOperations['settleBatch'];
  readonly turnStampOf: ToolCatalogOperations['turnStampOf'];
  readonly fileResumedScript: ToolScriptsOperations['fileResumedScript'];
  readonly emitToolEnd: ToolObservationsOperations['emitToolEnd'];
  readonly bracketSettled: ToolSettlementOperations['bracketSettled'];
}

/** Compose only the existing credential resume door and its original landing order. */
export function buildResumeCredential(
  deps: Pick<
    ToolCallsHandlerDeps,
    | 'inputsLayer'
    | 'answerLayer'
    | 'resultsLayer'
    | 'negativeClaimsArmed'
    | 'stepPlanFor'
    | 'findings'
    | 'findingsJudge'
  >,
  links: ResumeCredentialLinks,
) {
  const resumeCredential = async (
    scope: TypedScope<AgentState>,
    frame: ResumeSignInFrame,
  ): Promise<void> => {
    const { toolName, toolCallId, startMs } = frame;
    const occurrence = callOccurrenceField(frame.callOccurrenceKey);
    const iteration = scope.iteration as number;
    const storedArgs = scope.$getValue('pausedCredentialArgs');
    const taken = storedArgs === undefined ? undefined : takeArguments(storedArgs);
    const args = taken?.kind === 'copied' ? taken.args : {};
    const env = scope.$getEnv();
    // Resolved against the party the checkpoint carries (9.92.0).
    const resolved = links.resolveTool(toolName, scope.pausedToolParty as ToolParty | undefined);
    const tool = resolved.tool;
    /** What the call's `execute` saw — its script row reads it. */
    const scriptSeen: ResumedCallFacts = { ...occurrence };
    try {
      const dispatched: ResumedCallResult =
        frame.declined !== undefined
          ? await links.decline(scope, frame.declined)
          : taken?.kind === 'copied'
          ? await links.resolveCredentialAndExecute(
              scope,
              resolved,
              toolName,
              args,
              toolCallId,
              iteration,
              env,
              'credential',
              scriptSeen,
            )
          : { result: `Tool '${toolName}' could not be authorized after the wait.`, error: true };
      await links.goOn(scope);
      let result = dispatched.result;
      const error = dispatched.error;
      let modelResult: unknown;
      let deniedByHook: true | undefined;
      let toolResultDisposition: LLMMessage['toolResultDisposition'];
      if (dispatched.executed === true) {
        ({ modelResult, toolResultDisposition, deniedByHook } = await links.afterMoment(scope, {
          returned:
            scriptSeen.toolResultExecution === 'returned' &&
            error !== true &&
            dispatched.ceilingRefused !== true,
          ...occurrence,
          ...(tool && { tool }),
          toolName,
          toolCallId,
          iteration,
          args,
          result,
          negativeResultId: dispatched.negativeResultId,
          ...(scriptSeen.resultFinalizer && {
            onSourceWithheld: scriptSeen.resultFinalizer.withheld,
          }),
          ...(error === true && { error: true }),
          history: [...(scope.history as readonly LLMMessage[])],
          ...(scope.runIdentity && { identity: scope.runIdentity }),
          ...(env.signal && { signal: env.signal }),
        }));
      }
      if (modelResult === undefined) modelResult = result;
      // Placement then the truncation net — the batch loop's precedence.
      const consentPlaced = await links.placeResults(
        scope,
        { toolName, toolCallId, iteration, ...occurrence },
        { result, modelResult },
        dispatched.executed === true && error !== true && dispatched.ceilingRefused !== true,
      );
      let consentCapped = links.capResults(toolName, consentPlaced);
      modelResult = consentCapped.modelResult;
      if (scriptSeen.resultFinalizer) {
        const uncapped = modelResult === consentPlaced.modelResult;
        const finalized = await finalizeResumedResult(
          scope,
          scriptSeen.resultFinalizer,
          toolName,
          consentCapped,
          {
            eligible:
              dispatched.executed === true &&
              error !== true &&
              dispatched.ceilingRefused !== true &&
              uncapped,
            ...(dispatched.envelope?.status !== undefined && {
              status: dispatched.envelope?.status,
            }),
            ...(!uncapped && { unavailableReason: 'result-capped' as const }),
          },
          links.capResults,
          dispatched.negativeResultId,
        );
        consentCapped = finalized.values;
        modelResult = consentCapped.modelResult;
        if (finalized.refused) {
          result = consentCapped.result;
          dispatched.ceilingRefused = true;
          dispatched.envelope = { content: result, effects: [], status: 'invalid', malformed: [] };
        }
      }
      scriptSeen.resultFinalizer?.assertFinalized();
      const sourceHalt = sourceEvidenceHaltOf(scope);
      if (sourceHalt && dispatched.halt === undefined)
        scope.$break(`policy-halt: ${sourceHalt.reason}`);
      let consentResultStr =
        typeof modelResult === 'string' ? modelResult : safeStringify(modelResult);
      const servedToolText = consentResultStr;
      const consentToolChars = servedToolText.length;
      if (deps.negativeClaimsArmed === true)
        consentResultStr = serveNegativeHandle(
          scope,
          dispatched.negativeResultId,
          consentResultStr,
        );
      // Typed tool effects (9.19.0) — same judge as every other path.
      const consentEnvelope =
        dispatched.executed === true && error !== true ? dispatched.envelope : undefined;
      // How the call settled — read by the step and by the message's `outcome`.
      const consentSettled: DispatchSettlement = {
        ran: dispatched.executed === true,
        clean: error !== true && dispatched.ceilingRefused !== true,
        ...(consentEnvelope?.status !== undefined && { status: consentEnvelope.status }),
        ...(dispatched.executed === true &&
          error !== true &&
          dispatched.unknownStatus !== undefined && { unknownStatus: dispatched.unknownStatus }),
      };
      // Step boundary (9.18.0) — a step tool that waited on 3LO consent
      // advances or holds its step on the resumed dispatch by the same rule as
      // the batch loop (`stepOutcomeOf`). A blocked credential ran nothing, and
      // a ceiling-refused result is not clean (9.20.0): both hold silently.
      if (deps.stepPlanFor) {
        consentResultStr = links.applyStepReturn(
          scope,
          { toolName, toolCallId, iteration, ...occurrence, settled: consentSettled },
          consentResultStr,
        );
      }
      if (consentEnvelope !== undefined && !deniedByHook) {
        const consentTransition: TransitionBatchState = { losers: [] };
        consentResultStr += links.applyToolEffects(
          scope,
          { toolName, toolCallId, iteration, ...occurrence },
          consentEnvelope,
          consentTransition,
        );
        links.emitTransitionConflict(scope, iteration, consentTransition);
      }
      // The batch settlement (9.113.0) — the ask path's twin.
      const resultReplaced =
        dispatched.halt !== undefined ||
        sourceHalt !== undefined ||
        !Object.is(modelResult, consentPlaced.modelResult);
      const consentSettlement = links.settleBatch(
        [
          ...(scope.history as readonly LLMMessage[]),
          admitDeclaredToolFailure(
            scope,
            {
              role: 'tool',
              content: consentResultStr,
              ...scriptSeen.skillListingFor?.(consentResultStr),
              ...(deps.negativeClaimsArmed === true && { toolChars: consentToolChars }),
              toolCallId,
              toolName,
              ...occurrence,
              ...(deps.findings === true &&
                dispatched.executed !== true && { toolResultOrigin: 'not-entered' as const }),
              ...toolResultExecutionField(
                deps.answerLayer,
                scriptSeen.toolResultExecution,
                !consentSettled.clean || resultReplaced,
                {
                  scope,
                  counts: consentEnvelope?.outputCounts,
                  disposition: toolResultDisposition,
                },
              ),
              ...(toolResultDisposition !== undefined && { toolResultDisposition }),
              ...toolFailureCategoryField(
                scriptSeen,
                consentSettled,
                resultReplaced || toolResultDisposition !== undefined,
              ),
              ...innerCallsFieldOf(scope, toolCallId, iteration),
              // A blocked credential ran nothing → 'refused'; read by the check-in trail.
              ...outcomeField(consentSettled),
              ...reportedStatusField(consentSettled),
            },
            consentEnvelope?.declaredFailure,
          ),
        ],
        { toolName, toolCallId, ...occurrence },
      );
      const consentHistory = consentSettlement.history;
      commitSettledToolHistory(scope, consentHistory);
      scope.lastToolResult = {
        toolName,
        result: consentResultStr,
        ...(consentEnvelope?.status !== undefined && { status: consentEnvelope.status }),
      };
      appendBatchResult(scope, {
        toolName,
        result: consentResultStr,
        toolCallId,
        ...occurrence,
        ...(deps.resultsLayer === true &&
          missingResultFields(dispatched.executed === true, scriptSeen.threw)),
        ...(consentEnvelope?.status !== undefined && { status: consentEnvelope.status }),
      });
      await judgeLanded(
        scope,
        deps.findingsJudge,
        dispatched.executed === true,
        { toolName, result: consentResultStr, toolCallId, ...occurrence },
        iteration,
        links.turnStampOf(scope),
      );
      links.fileResumedScript(scope, {
        toolName,
        toolCallId,
        iteration,
        carried: args,
        entered: dispatched.executed === true,
        seen: scriptSeen,
      });
      recordServedLimits(
        scope,
        { toolName, toolCallId, ...occurrence },
        scriptSeen.toolResultExecution === 'returned' &&
          consentSettled.ran &&
          consentSettled.clean &&
          !dispatched.halt &&
          !sourceHalt,
        toolResultDisposition,
        consentCapped.cut,
        scriptSeen,
        servedToolText,
      );
      links.emitToolEnd(
        scope,
        toolName,
        {
          toolCallId,
          ...occurrence,
          result: consentCapped.result,
          durationMs: Date.now() - startMs,
          ...(error === true && { error: true }),
          ...(consentEnvelope?.status !== undefined && { status: consentEnvelope.status }),
          ...(consentCapped.modelResult !== consentCapped.result && {
            modelResult: consentCapped.modelResult,
          }),
        },
        dispatched.executed === true,
        undefined,
        dispatched.negativeResultId,
        args,
        scriptSeen.pendingAtReturn,
      );
      links.bracketSettled(scope, consentSettlement);
      typedEmit(scope, 'agentfootprint.agent.iteration_end', {
        turnIndex: 0,
        iterIndex: iteration,
        // The brackets this leg closed — see the ask path's twin.
        toolCallCount: 1 + consentSettlement.settled.length,
        history: consentHistory,
      });
      if (deps.inputsLayer === true) scope.argumentAsk = undefined;
      scope.iteration = iteration + 1;
      // Clear ALL pause checkpoint fields (shared + credential).
      await links.endCall(scope);
      scope.pausedToolCallId = '';
      scope.pausedToolName = '';
      scope.pausedToolStartMs = 0;
      scope.pausedCredential = false;
      scope.pausedGatePolicy = undefined;
      scope.pausedCredentialArgs = undefined;
      scope.pausedCredentialService = undefined;
      if (scope.pausedToolParty !== undefined) scope.pausedToolParty = undefined;
      if (dispatched.halt !== undefined) haltResumedCall(scope, dispatched.halt, iteration);
      return;
    } catch (error) {
      scriptSeen.resultFinalizer?.withheld();
      throw error;
    } finally {
      scriptSeen.resultFinalizer?.close();
    }
  };
  return { resumeCredential };
}
