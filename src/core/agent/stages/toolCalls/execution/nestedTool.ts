import { interrupt, type TypedScope } from 'footprintjs';
import {
  bindNestedToolLeg,
  nestedToolUnavailable,
  nestedToolWaitOf,
  readNestedToolAnswer,
  readNestedToolWait,
  registrationOf,
  type NestedToolWait,
} from '../../../../nestedToolApproval.js';
import { isPauseRequest } from '../../../../pause.js';
import { nestedResultPolicyIdentity } from '../../../../nestedToolResultPolicy.js';
import {
  readCallOccurrenceKey,
  storedCallOccurrenceField,
} from '../../../../../lib/callOccurrence.js';
import {
  canStorePrivateFields,
  markPrivateFields,
  policyInForce,
  privateFieldsInForce,
} from '../../../../../redaction/runRedaction.js';
import type { LLMMessage } from '../../../../../provider-contract/types.js';
import type { Tool, ToolExecutionContext } from '../../../../../tools/tools.js';
import type { AgentState } from '../../../types.js';
import type { ToolCallOperations } from '../compose.js';
import type { ToolCallsHandlerDeps } from '../contracts/handlerDeps.js';
import { keyedPausedProposal } from '../resume/pausedOccurrence.js';
import { saveServedParties } from '../../servedParties.js';
import { bindOuterCall } from '../../../innerCallOuter.js';

type Scope = TypedScope<AgentState>;
export type NestedToolAdmission = Pick<
  ToolCallsHandlerDeps,
  | 'permissionChecker'
  | 'toolMiddleware'
  | 'stepPlanFor'
  | 'registryByName'
  | 'externalToolProvider'
  | 'listedScopedTools'
  | 'findings'
  | 'negativeClaimsArmed'
  | 'time'
>;

function admit(scope: Scope, deps: NestedToolAdmission, name: string, tool: Tool): void {
  // This first adapter accepts the static, already admitted tool door. Re-entry
  // through an armed before-tool policy needs its own supported handoff.
  if (
    !canStorePrivateFields(scope) ||
    deps.registryByName.get(name)?.execute !== tool.execute ||
    deps.externalToolProvider !== undefined ||
    deps.permissionChecker !== undefined ||
    deps.toolMiddleware?.some((link) => 'onToolCall' in link) ||
    deps.listedScopedTools?.has(name) ||
    deps.stepPlanFor !== undefined ||
    deps.findings === true ||
    deps.negativeClaimsArmed === true ||
    deps.time !== undefined ||
    tool.composedOf?.length ||
    tool.wants !== undefined ||
    tool.needs !== undefined
  )
    throw nestedToolUnavailable();
}

function resultPolicyOf(
  deps: NestedToolAdmission,
  registration: NonNullable<ReturnType<typeof registrationOf>>,
): string {
  const identity = nestedResultPolicyIdentity(deps.toolMiddleware ?? [], registration.resultPolicy);
  if (identity === undefined) throw nestedToolUnavailable();
  return identity;
}

/** A plain batch never reads the feature's working field. */
export function hasNestedToolWait(scope: Scope): boolean {
  return (
    privateFieldsInForce(scope)?.keys.includes('pausedNestedTool') === true &&
    scope.pausedNestedTool !== undefined
  );
}

export function bindInitialNestedTool(
  scope: Scope,
  deps: NestedToolAdmission,
  call: { readonly name: string },
  tool: Tool,
  context: ToolExecutionContext,
  asked: boolean,
): void {
  const registration = registrationOf(tool);
  if (registration === undefined) return;
  admit(scope, deps, call.name, tool);
  const occurrence = readCallOccurrenceKey(call);
  if (asked || typeof occurrence !== 'string') throw nestedToolUnavailable();
  bindNestedToolLeg(context, { occurrence, resultPolicy: resultPolicyOf(deps, registration) });
}

export function saveNestedToolWait(scope: Scope, wait: NestedToolWait): void {
  if (!canStorePrivateFields(scope)) throw nestedToolUnavailable();
  markPrivateFields(scope, [{ root: 'pausedNestedTool', path: '' }]);
  scope.pausedNestedTool = wait;
}

function offered(wait: NestedToolWait) {
  const { kind, requestId, question } = wait.question;
  return { reason: question, expects: { kind, requestId } };
}

export function interruptNestedTool(scope: Scope): never {
  interrupt(scope, offered(readNestedToolWait(scope.pausedNestedTool)));
  throw nestedToolUnavailable();
}

export async function resumeNestedTool(
  scope: Scope,
  deps: ToolCallsHandlerDeps,
  operations: ToolCallOperations,
): Promise<void> {
  const wait = readNestedToolWait(scope.pausedNestedTool);
  const toolName = scope.pausedToolName;
  const toolCallId = scope.pausedToolCallId;
  const startMs = scope.pausedToolStartMs;
  const history = scope.history as readonly LLMMessage[];
  const proposal = keyedPausedProposal(history, toolCallId, toolName);
  if (!proposal || readCallOccurrenceKey(proposal) !== wait.occurrence)
    throw nestedToolUnavailable();
  const tool = operations.resolveTool(toolName).tool;
  const registration = tool === undefined ? undefined : registrationOf(tool);
  if (!tool || registration?.implementation !== wait.implementation) throw nestedToolUnavailable();
  admit(scope, deps, toolName, tool);
  const resultPolicy = resultPolicyOf(deps, registration);
  if (wait.resultPolicy !== resultPolicy) throw nestedToolUnavailable();
  const input = interrupt(scope, offered(wait));
  const answer = readNestedToolAnswer(wait.question, input);
  const { signal } = scope.$getEnv();
  signal?.throwIfAborted();

  const args = scope.pausedToolArgs;
  if (args === undefined) throw nestedToolUnavailable();
  deps.resources?.answer.record();
  const iteration = scope.iteration as number;
  const occurrence = storedCallOccurrenceField(proposal);
  const binding = bindOuterCall();
  const session = operations.sessionContext(scope, toolName, toolCallId);
  const context: ToolExecutionContext = {
    toolCallId,
    iteration,
    ...(signal && { signal }),
    credentials: operations.credentialsIn(scope, undefined),
    hasCredentials: operations.hasCredentials,
    ...operations.toolArtifacts(
      scope,
      toolName,
      toolCallId,
      undefined,
      occurrence.callOccurrenceKey,
      binding,
      undefined,
      session.registerPointerCleanup,
    ),
    ...operations.toolProgress(scope, { toolName, toolCallId, iteration }),
    ...operations.toolDispatchCtx(
      scope,
      session.context,
      { toolName, toolCallId, iteration, ...occurrence, history: () => [...history], binding },
      signal,
    ),
    redact: policyInForce(scope),
  };
  bindNestedToolLeg(context, {
    occurrence: wait.occurrence,
    resultPolicy,
    resume: { wait, answer },
  });
  let result: unknown;
  const invoke = async () => {
    try {
      result = await tool.execute(args, context);
    } finally {
      await binding.close(signal);
    }
  };
  try {
    // Admission and draining stay together inside the authenticated child leg.
    if (deps.withinChild) {
      await deps.withinChild(
        {
          requestId: wait.question.requestId,
          childGate: wait.gate.id,
          revision: wait.gate.revision,
          occurrence: wait.occurrence,
          stage: scope.$attempt().series,
        },
        invoke,
      );
    } else await invoke();
  } catch (error) {
    const next = isPauseRequest(error) ? nestedToolWaitOf(error) : undefined;
    if (next === undefined) throw error;
    saveServedParties(scope, deps.servedTools, {
      calls: scope.llmLatestToolCalls ?? [],
      iteration,
      partyOf: (name) => operations.resolveTool(name).party,
      paused: { id: toolCallId, name: toolName },
    });
    saveNestedToolWait(scope, next);
    return interruptNestedTool(scope);
  }
  signal?.throwIfAborted();
  scope.pausedNestedTool = undefined;
  await operations.resumePlain(scope, {
    input: result,
    answerRecorded: true,
    toolName,
    toolCallId,
    startMs,
    ...occurrence,
  });
}
