import { flowChart, type TypedScope } from 'footprintjs';
import { ArrayMergeMode } from 'footprintjs/advanced';
import {
  memoryInjectionKey,
  memoryRecallOutcomesKey,
  retrievalEvidenceKey,
} from '../../../memory/define.types.js';
import type { AgentChartDeps } from '../buildAgentChart.js';
import type { AgentState } from '../types.js';
import { PASS_MODE } from '../passMode.js';

type State = Record<string, unknown>;

// Never spread the parent. These are the actual Agent fields used on a pass.
// Frozen aliases are per key so a selected input keeps its native redaction rule.
// Pause carriers, executor data, previous native visits and caller-owned args
// never travel through this list. The checkpoint owns a paused pass.
const constants = [
  'verificationPlanPin',
  'initialArgumentAdmission',
  'userMessage',
  'maxIterations',
  'turnStartMs',
  'runIdentity',
  'runIdentitySource',
  'memberRun',
  'runSessionId',
  'runRedaction',
  'turnNumber',
  'costBudgetOnExceed',
  'forcedOutputToolName',
  'cachingDisabled',
  'recentHitRate',
  'entryScores',
  'entryScorer',
  'turnRoute',
  'answerReviewMode',
  'honestyLayers',
  'userMessageFrom',
  'timeLine',
  'ontology',
  'resolvedModel',
  'resolvedParallelToolCalls',
  'resolvedCurrentTurnData',
  'resolvedCacheLayout',
  'resumeAppendedInstructions',
  'resolvedAppendedInstructions',
  'resolvedInstructions',
] satisfies (keyof AgentState)[];
const writable = [
  'previousCodeExecutionReceipt',
  'findingsContextBytes',
  'findingsLayout',
  'toolWantsByName',
  'turnCatalogCapture',
  'activatedInjectionIds',
  'codeExecutionReceipt',
  'answerExecutionClaims',
  'modelReplyRunId',
  'sourceConsultation',
  'sourceConsultationInterrupted',
  'retrievalRequest',
  'libraryResultLimitsIncomplete',
  'libraryResultLimits',
  'sourceEvidence',
  'history',
  'iteration',
  'finalContent',
  'totalInputTokens',
  'totalOutputTokens',
  'totalCacheReadTokens',
  'turnCatalogAttempts',
  'newMessages',
  'contextTokensRemaining',
  'servedSystemSkillBodies',
  'systemPromptInjections',
  'messagesInjections',
  'toolsInjections',
  'llmLatestContent',
  'llmLatestToolCalls',
  'toolResourceOwner',
  'servedToolParties',
  'middlewareDecisions',
  'outputAttempts',
  'answerGuarantee',
  'answerValidation',
  'answerValidationBlocked',
  'toolCallLedger',
  'answerValidationCommitted',
  'outputSchemaFailure',
  'outputContractUnmet',
  'evidenceUnsupported',
  'evidenceRevisionSpent',
  'evidenceRecovery',
  'evidenceRecoveryUsed',
  'toolsOffAfterRevision',
  'wrapUpAsked',
  'unsupportedValues',
  'timeScope',
  'messageDeniedReason',
  'messageDeniedPhase',
  'messageDeniedBy',
  'cumTokensInput',
  'cumTokensOutput',
  'cumEstimatedUsd',
  'costBudgetHit',
  'stoppedEarly',
  'activeInjections',
  'lastToolResult',
  'toolResults',
  'toolResultsIteration',
  'messagesDelivery',
  'deliveredMessageKeys',
  'dynamicToolSchemas',
  'receipt',
  'findingsServe',
  'findingsAnswerAsk',
  'placedTickets',
  'hiddenSkillIds',
  'cacheMarkers',
  'skillHistory',
  'currentSkillId',
  'pendingSkillPick',
  'stepPointer',
  'stepNudgeSpent',
  'skillRefusalsThisTurn',
  'skillEscalated',
  'pendingToolTransition',
  'instructionLeases',
  'acceptedSkillPicks',
  'mapEngagement',
  'sourceLinkServedRows',
  'sourceLinkConsumer',
  'sourceLinkRows',
  'sourceLinkRowsBounded',
  'coverageDeclared',
  'searchResumePin',
  'citationSources',
  'acceptedCitationOffer',
  'answerCitations',
  'resultIdentities',
  'negativeClaimState',
  'answerNegatives',
  'answerCoverage',
  'claimFacts',
  'findingsRequest',
  'findingsBatchRecordedAt',
  'findingsLedger',
  'findingsDisputes',
  'provenWindowWithdrawn',
  'scriptsDropped',
  'argumentSourceOmissionRows',
  'sourceDeclarationCorrectionSpent',
  'answerReviewSpent',
  'answerReview',
  'answerAssessment',
  'answerStandingLine',
  'answerStandingNames',
  'answerStandingLineOmittedByRaiseOn',
  'argumentResolutions',
  'argumentAsk',
  'argumentAnswersKept',
  'toolChoices',
  'compactions',
  'foldedSpans',
  'policyHaltReason',
  'policyHaltTellLLM',
  'policyHaltTarget',
  'policyHaltInnerCallId',
  'policyHaltArgs',
  'policyHaltIteration',
  'policyHaltCheckerId',
  'rawThinking',
  'thinkingBlocks',
  'llmLatestReplay',
  'llmLatestStopReason',
  'llmLatestNativeOutput',
  'reliabilityFailKind',
  'reliabilityFailPayload',
  'reliabilityFailReason',
  'reliabilityFailCauseMessage',
  'reliabilityFailCauseName',
  'enteredToolCalls',
  'enteredToolCallsComplete',
  'settledToolCalls',
  'settledToolCallsComplete',
] satisfies (keyof AgentState)[];
// Additional keys whose canonical writers use $setValue.
const mutable = [
  ...writable,
  'requestReplay',
  'servedInjectionIds',
  'integrityFindingRows',
  'integrityFindingIds',
  'parkedToolNames',
  'providerIntervention',
  'passSlots',
  'innerCallPolicyArgs',
];
const disposition = 'passDisposition';

// The single-item array is an atomic replacement across native mapper commits.
// All buckets are required, including explicitly empty ones.
export function hasSlotCapture(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== 1) return false;
  const buckets = value[0] as State | undefined;
  return ['systemPrompt', 'messages', 'tools'].every((key) => Array.isArray(buckets?.[key]));
}
// The engine replaces top-level arrays but appends arrays nested in records.
// The pass starts with its parent's settled calls. Emit only the new suffix.
// Compare by position so a real second call with the same ID stays visible.
function appendedCalls(prior: AgentState['toolCallLedger'], next: AgentState['toolCallLedger']) {
  if (!prior) return next;
  if (
    !Array.isArray(prior.calls) ||
    !Array.isArray(next?.calls) ||
    prior.inFlight?.length ||
    !prior.calls.every((before, index) => {
      const after = next.calls[index];
      return (
        before &&
        after &&
        before.callId === after.callId &&
        before.name === after.name &&
        before.outcome === after.outcome
      );
    })
  )
    return { calls: [], complete: false };
  return {
    ...next,
    complete: prior.complete === true && next.complete === true,
    calls: next.calls.slice(prior.calls.length),
  };
}

export function startPass(deps: AgentChartDeps) {
  const keys = [
    ...constants,
    ...mutable,
    ...deps.memories.flatMap(({ id }) => [
      memoryInjectionKey(id),
      memoryRecallOutcomesKey(id),
      retrievalEvidenceKey(id),
    ]),
  ];
  const seed = (scope: TypedScope<AgentState>) => {
    const args = scope.$getArgs<State>();
    for (const key of keys) {
      const value = args['beforePass_' + key];
      if (value !== undefined) scope.$setValue(key, value);
    }
    scope.$setValue('passMode', PASS_MODE);
  };
  const builder = flowChart<AgentState>('Begin pass', seed, 'pass-seed', {
    ...(deps.structureRecorders !== undefined && {
      structureRecorders: [...deps.structureRecorders],
    }),
    description:
      'ReAct: evaluate results, assemble the request, call the model, route once and act',
  });
  const options = {
    inputMapper: (parent: State) => {
      if (parent[disposition] === 'repeat' && !hasSlotCapture(parent.passSlots))
        throw new TypeError('Missing prior pass slot capture');
      const input: State = {};
      for (const key of keys)
        if (parent[key] !== undefined) input['beforePass_' + key] = parent[key];
      return input;
    },
    outputMapper: (pass: State, parent: State) => {
      const output: State = { [disposition]: pass[disposition] };
      for (const key of mutable)
        if (pass[key] !== undefined || parent[key] !== undefined) output[key] = pass[key];
      if (parent.toolCallLedger !== undefined)
        output.toolCallLedger = appendedCalls(
          parent.toolCallLedger as AgentState['toolCallLedger'],
          pass.toolCallLedger as AgentState['toolCallLedger'],
        );
      return output;
    },
    arrayMerge: ArrayMergeMode.Replace,
    propagateBreak: true,
  };
  return { builder, options };
}

export function passRoute(deps: AgentChartDeps) {
  return async (scope: TypedScope<AgentState>) => {
    const choice = await deps.routeDecider(scope as never);
    const repeat =
      choice === 'tool-calls' ||
      (choice === 'step-nudge' && deps.stepNudgeStage) ||
      (choice === 'output-retry' && deps.outputRetryStage) ||
      (choice === 'answer-review' && deps.answerReviewStage) ||
      (choice === 'negative-recheck' && deps.negativeRecheckStage) ||
      (choice === 'evidence-recheck' && deps.evidenceRecheckStage) ||
      (choice === 'wrap-up' && deps.wrapUpStage);
    if (!repeat && choice !== 'final') throw new TypeError('Unknown ReAct pass branch');
    scope.$setValue(disposition, repeat ? 'repeat' : 'final');
    return choice;
  };
}

export function continuePass(scope: TypedScope<AgentState>) {
  const action = scope.$getValue(disposition);
  if (action !== 'repeat' && action !== 'final') throw new TypeError('Incomplete ReAct pass');
  return action;
}
