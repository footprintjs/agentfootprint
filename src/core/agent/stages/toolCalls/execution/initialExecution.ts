import type { TypedScope } from 'footprintjs';
import { throwIfAborted } from '../../../../../lib/abort.js';
import { nativeRuntimeStageId, retainedStateValue } from '../../../../../redaction/runRedaction.js';
import { ARGUMENT_ADMISSION_UNAVAILABLE } from '../../../../../tools/initialArgumentConstraint.js';
import type { ToolArgs } from '../../../../../tools/runChain.js';
import type { Tool, ToolExecutionContext } from '../../../../../tools/tools.js';
import { beginDeclaredToolDispatch } from '../../../honesty/declaredToolDispatch.js';
import { markWantedResultsRead } from '../../../honesty/libraryResultLimits.js';
import { recordToolEntry } from '../../../honesty/enteredToolCalls.js';
import { noteExecutionEntry } from '../../../scripts/executionEvidence.js';
import type { AgentState } from '../../../types.js';
import type { CallExecution } from '../contracts/callCells.js';
import type { DispatchCall } from '../contracts/batchCall.js';
import type { CallArtifactInputs } from '../contracts/invocationInputs.js';
import {
  canShowInitialArguments,
  flatArgumentSnapshot,
  matchesInitialArgumentIdentity,
  type PreparedInitialArgumentAdmission,
} from './initialArgumentAdmission.js';

function recordEntry(scope: TypedScope<AgentState>, call: DispatchCall) {
  recordToolEntry(scope, call.callOccurrenceKey);
  noteExecutionEntry(scope);
}

function accept(
  plan: PreparedInitialArgumentAdmission,
  scope: TypedScope<AgentState>,
  tool: Tool,
  args: ToolArgs,
  context: ToolExecutionContext,
): void {
  const { registration, receipt, digest } = plan;
  try {
    const visible =
      canShowInitialArguments(registration.receiver, plan.args) &&
      JSON.stringify(retainedStateValue(scope, 'initialArgumentAdmission', receipt)) ===
        JSON.stringify(receipt);
    const { identity, signal } = context;
    if (
      visible &&
      registration.schema === tool.schema &&
      receipt.runId === context.runId &&
      matchesInitialArgumentIdentity(receipt.identity, identity) &&
      receipt.runtimeStageId === nativeRuntimeStageId(scope) &&
      JSON.stringify(flatArgumentSnapshot(args)) === JSON.stringify(plan.args)
    ) {
      throwIfAborted(signal);
      const acknowledged: unknown = registration.constraint.admit(receipt, digest);
      if (acknowledged === digest) {
        throwIfAborted(signal);
        return;
      }
      if (acknowledged instanceof Promise) void acknowledged.catch(() => undefined);
    }
  } catch {
    throwIfAborted(context.signal);
  }
  throw new Error(ARGUMENT_ADMISSION_UNAVAILABLE);
}

export function startInitialExecution(
  scope: TypedScope<AgentState>,
  tool: Tool,
  frame: {
    tc: DispatchCall;
    callArguments: { callArgs: ToolArgs };
    wanted: CallArtifactInputs;
    execution: CallExecution;
    argumentAdmission: PreparedInitialArgumentAdmission | undefined;
  },
  context: ToolExecutionContext,
  mark: { entered: boolean },
) {
  const { execution, argumentAdmission: admission, tc: call } = frame;
  const args = frame.callArguments.callArgs;
  markWantedResultsRead(scope, frame.wanted.wantedMeta);
  if (admission === undefined) {
    recordEntry(scope, call);
    mark.entered = true;
  }
  const dispatch = beginDeclaredToolDispatch(scope, call.name);
  const startedAt = Date.now();
  const startedMonotonic = performance.now();

  if (admission === undefined)
    return { result: tool.execute(args, context), dispatch, startedAt, startedMonotonic };

  const invoke = Reflect.apply;
  const { execute, receiver } = admission.registration;
  const parameters = [
    admission.args,
    { ...context, identity: admission.receipt.identity },
  ] as const;
  accept(admission, scope, tool, args, context);
  execution.executed = true;
  mark.entered = true;
  try {
    return { result: invoke(execute, receiver, parameters), dispatch, startedAt, startedMonotonic };
  } finally {
    recordEntry(scope, call);
  }
}
