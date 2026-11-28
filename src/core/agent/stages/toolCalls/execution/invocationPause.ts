import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../../types.js';
import type { LLMMessage } from '../../../../../provider-contract/types.js';
import type { ToolArgs } from '../../../../../tools/runChain.js';
import { commitSettledToolHistory } from '../../../honesty/settledToolCalls.js';
import { pauseNegativeCall } from '../../../negativeClaims/capture.js';
import type { buildToolArtifactsOperations } from './artifactsOperations.js';

/** Commit the already landed batch prefix and the tool invocation that is still waiting. */
export function commitInvocationPause(
  scope: TypedScope<AgentState>,
  call: { readonly id: string; readonly name: string },
  startMs: number,
  args: ToolArgs,
  history: LLMMessage[],
  negativeResultId: Parameters<typeof pauseNegativeCall>[1] | undefined,
): void {
  if (negativeResultId !== undefined) pauseNegativeCall(scope, negativeResultId);
  commitSettledToolHistory(scope, history);
  scope.pausedToolCallId = call.id;
  scope.pausedToolName = call.name;
  scope.pausedToolStartMs = startMs;
  // The after-tool half needs the arguments as actually dispatched.
  scope.pausedToolArgs = args;
}

/** Only a registered component and a resolvable props reference may leave the caller's scope. */
export function checkInvocationPauseComponent(
  scope: TypedScope<AgentState>,
  name: string,
  data: unknown,
  assertComponentDeliverable: ReturnType<
    typeof buildToolArtifactsOperations
  >['assertComponentDeliverable'],
): Promise<unknown> | undefined {
  if (typeof data !== 'object' || data === null) return;
  const component = (data as { component?: unknown }).component;
  return component === undefined
    ? undefined
    : assertComponentDeliverable(scope, name, component, `askHuman in tool '${name}'`);
}
