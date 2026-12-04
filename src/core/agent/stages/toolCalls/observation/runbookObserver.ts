import type { RedactionPolicy, TypedScope } from 'footprintjs';
import {
  storedCallOccurrenceField,
  type CallOccurrenceKey,
} from '../../../../../lib/callOccurrence.js';
import { typedEmit } from '../../../../../recorders/core/typedEmit.js';
import { unionRedactionPolicies } from '../../../../../redaction/policy.js';
import { policyInForce, servingAhead } from '../../../../../redaction/runRedaction.js';
import type { AgentfootprintEventMap } from '../../../../../events/registry.js';
import type { RunbookInvocationFacts } from '../../../../runbook/index.js';
import type { RunbookDispatchObserver } from '../../../../runbookDispatch.js';
import type { ToolProgressOperations } from '../contracts/operations/progress.js';
import type { InnerToolProgressPayload } from '../../../../../events/payloads/stream.js';
import type { AgentState } from '../../../types.js';

type LifecycleType =
  | 'agentfootprint.stream.inner_tool_start'
  | 'agentfootprint.stream.inner_tool_end';

export function runbookFactsOf(current: RunbookInvocationFacts): RunbookInvocationFacts {
  return Object.freeze({
    ...(current?.runId !== undefined && { runId: current.runId }),
    ...(current?.sessionId !== undefined && { sessionId: current.sessionId }),
    ...(current?.identity !== undefined && {
      identity: Object.freeze({
        ...(current.identity.tenant !== undefined && { tenant: current.identity.tenant }),
        ...(current.identity.principal !== undefined && { principal: current.identity.principal }),
        conversationId: current.identity.conversationId,
      }),
    }),
  });
}

export function observeRunbook(
  scope: TypedScope<AgentState>,
  parent: { toolCallId: string; iteration: number; callOccurrenceKey?: CallOccurrenceKey },
  facts: RunbookInvocationFacts,
  progress: ToolProgressOperations['toolProgress'],
  live: () => boolean,
  policy?: RedactionPolicy,
): RunbookDispatchObserver {
  if (!live()) throw new Error('This runbook dispatch has already closed.');
  const { callOccurrenceKey } = storedCallOccurrenceField(parent);
  const owner = {
    outerToolCallId: parent.toolCallId,
    iteration: parent.iteration,
    ...(facts.runId !== undefined && { runId: facts.runId }),
    ...(callOccurrenceKey !== undefined && { parentCallOccurrenceKey: callOccurrenceKey }),
  };
  const callerPolicy = policyInForce(scope);
  const joined = unionRedactionPolicies(policy, callerPolicy);
  const serving = servingAhead(joined);
  // The outer record also describes an enrolled invocation which called no children.
  const previous = scope.$getValue('runbookInvocations');
  scope.$setValue('runbookInvocations', [
    ...(Array.isArray(previous) ? previous : []),
    serving.payload('runbookInvocations', { ...facts, ...owner, forwardInnerToolEvents: true }),
  ]);

  const emit = <K extends LifecycleType>(
    type: K,
    data: AgentfootprintEventMap[K]['payload'],
  ): void => {
    // Apply the nested policy before delivery, including any live-reply relay.
    try {
      typedEmit(scope, type, serving.payload(type, data) as AgentfootprintEventMap[K]['payload']);
    } catch {
      // A retired scope or undeliverable observation cannot change the ingredient's outcome.
    }
  };
  return {
    facts,
    callerPolicy,
    child(toolName, toolCallId, innerSequence, signal) {
      const address = { ...owner, toolName, toolCallId, innerSequence };
      let open = false;
      return {
        start() {
          open = true;
          if (live())
            emit('agentfootprint.stream.inner_tool_start', { ...address, entered: false });
        },
        context: progress(scope, address, (report) => {
          if (!open || !live() || signal?.aborted) return undefined;
          const data: InnerToolProgressPayload = { ...report, ...owner, innerSequence };
          return serving.payload(
            'agentfootprint.stream.tool_progress',
            data,
          ) as InnerToolProgressPayload;
        }),
        end(entered, outcome) {
          open = false;
          if (live())
            emit('agentfootprint.stream.inner_tool_end', { ...address, entered, outcome });
        },
      };
    },
  };
}
