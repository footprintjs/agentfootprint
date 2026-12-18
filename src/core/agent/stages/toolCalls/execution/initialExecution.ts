import type { TypedScope } from 'footprintjs';
import { servedRun } from '../../../../../answer-validation/verification/fields/live.js';
import { throwIfAborted } from '../../../../../lib/abort.js';
import { readCallOccurrenceKey } from '../../../../../lib/callOccurrence.js';
import { nativeRuntimeStageId, retainedStateValue } from '../../../../../redaction/runRedaction.js';
import { ARGUMENT_ADMISSION_UNAVAILABLE } from '../../../../../tools/initialArgumentConstraint.js';
import type { ToolArgs } from '../../../../../tools/runChain.js';
import type { Tool, ToolExecutionContext } from '../../../../../tools/tools.js';
import { beginDeclaredToolDispatch } from '../../../honesty/declaredToolDispatch.js';
import { markWantedResultsRead } from '../../../honesty/libraryResultLimits.js';
import { retryAtEntry } from '../../../honesty/toolRetry.js';
import { recordToolEntry } from '../../../honesty/enteredToolCalls.js';
import {
  recordInitialArgumentCheck,
  type InitialArgumentRefusal,
} from '../../../honesty/initialArgumentAdmissionRecord.js';
import { noteExecutionEntry } from '../../../scripts/executionEvidence.js';
import type { AgentState } from '../../../types.js';
import type { CallExecution } from '../contracts/callCells.js';
import type { DispatchCall } from '../contracts/batchCall.js';
import type { CallArtifactInputs } from '../contracts/invocationInputs.js';
import {
  canShowInitialArguments,
  initialArgumentSnapshot,
  matchesInitialArgumentIdentity,
  type PreparedInitialArgumentAdmission,
} from './initialArgumentAdmission.js';

function recordEntry(
  scope: TypedScope<AgentState>,
  call: DispatchCall,
  tool: Tool,
  context: ToolExecutionContext,
  alreadyEntered = false,
) {
  const proof = retryAtEntry(
    scope,
    tool,
    call.name,
    call.id,
    call.callOccurrenceKey,
    context.runId,
  );
  // An identity callback may synchronously cancel this turn. A dispatch that
  // has already entered must still be recorded on its way out.
  if (!alreadyEntered) throwIfAborted(context.signal);
  recordToolEntry(scope, call.callOccurrenceKey, proof);
  noteExecutionEntry(scope);
}

function refusalAtEntry(
  plan: PreparedInitialArgumentAdmission,
  scope: TypedScope<AgentState>,
  tool: Tool,
  args: ToolArgs,
  context: ToolExecutionContext,
): InitialArgumentRefusal | undefined {
  const { registration, receipt, digest } = plan;
  let reason: InitialArgumentRefusal = 'record-withheld';
  try {
    const visible =
      canShowInitialArguments(registration, plan.args) &&
      JSON.stringify(retainedStateValue(scope, 'initialArgumentAdmission', receipt)) ===
        JSON.stringify(receipt);
    const { identity, signal } = context;
    if (!visible) return reason;
    reason = 'binding-changed';
    if (registration.schema !== tool.schema) return reason;
    if (
      receipt.runId !== context.runId ||
      !matchesInitialArgumentIdentity(receipt.identity, identity)
    )
      return 'identity-changed';
    if (
      receipt.runtimeStageId !== nativeRuntimeStageId(scope) ||
      JSON.stringify(initialArgumentSnapshot(args, registration)) !== JSON.stringify(plan.args)
    )
      return reason;
    throwIfAborted(signal);
    reason = 'ack-missing';
    const constraint = registration.constraint;
    const extra: [] | [ToolArgs] = constraint.additionalArguments === 'declared' ? [plan.args] : [];
    let acknowledged: unknown;
    if ('member' in receipt) {
      if (!('membership' in constraint)) return 'binding-changed';
      acknowledged = constraint.admit(receipt, digest, ...extra);
    } else {
      if ('membership' in constraint) return 'binding-changed';
      acknowledged = constraint.admit(receipt, digest, ...extra);
    }
    if (acknowledged === digest) {
      throwIfAborted(signal);
      return undefined;
    }
    if (acknowledged instanceof Promise) void acknowledged.catch(() => undefined);
  } catch {
    throwIfAborted(context.signal);
  }
  return reason;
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
    recordEntry(scope, call, tool, context);
    mark.entered = true;
  }
  const dispatch = beginDeclaredToolDispatch(scope, call.name);
  const startedAt = Date.now();
  const startedMonotonic = performance.now();

  const served = servedRun(scope);
  if (admission === undefined) {
    served?.enter(call.name, call.id, readCallOccurrenceKey(call) ?? undefined, args);
    return { result: tool.execute(args, context), dispatch, startedAt, startedMonotonic };
  }

  const invoke = Reflect.apply;
  const { execute, receiver } = admission.registration;
  const parameters = [
    admission.args,
    { ...context, identity: admission.receipt.identity },
  ] as const;
  // Resolve the address before acknowledgement. Only the private synchronous
  // snapshot of the already frozen entry arguments belongs after it.
  const address = served
    ? { name: call.name, id: call.id, key: readCallOccurrenceKey(call) ?? undefined }
    : undefined;
  const refusal = refusalAtEntry(admission, scope, tool, args, context);
  const { runId, callOccurrenceKey, sourceId, argument, value, revision } = admission.receipt;
  if (refusal !== undefined) {
    const identifiedRun =
      context.runId === runId && nativeRuntimeStageId(scope) === admission.receipt.runtimeStageId
        ? runId
        : undefined;
    recordInitialArgumentCheck(scope, identifiedRun, callOccurrenceKey, {
      status: 'refused',
      reason: refusal,
      sourceId,
      revision,
    });
    throw new Error(ARGUMENT_ADMISSION_UNAVAILABLE);
  }
  const receipt = admission.receipt;
  if ('member' in receipt && !receipt.member) {
    recordInitialArgumentCheck(scope, runId, callOccurrenceKey, {
      status: 'refused',
      reason: 'not-in-set',
      sourceId,
      argument,
      value,
      revision,
      member: false,
      digest: admission.digest,
    });
    throw new Error(ARGUMENT_ADMISSION_UNAVAILABLE);
  }
  execution.executed = true;
  mark.entered = true;
  try {
    if (address) served?.enter(address.name, address.id, address.key, parameters[0]);
    return { result: invoke(execute, receiver, parameters), dispatch, startedAt, startedMonotonic };
  } finally {
    recordEntry(scope, call, tool, context, true);
    // Native entry follows acknowledgement synchronously. Recording comes
    // after entry, including a handler that throws before returning a Promise.
    recordInitialArgumentCheck(scope, runId, callOccurrenceKey, {
      status: 'admitted',
      sourceId,
      argument,
      value,
      revision,
      ...('member' in receipt ? { member: true as const } : { allowed: receipt.allowed }),
      digest: admission.digest,
    });
  }
}

/**
 * Capture one ordinary returned field before post-processing or cleanup.
 * Possible effect envelopes have their own later admission. Leave that
 * identity unavailable rather than reading the envelope twice.
 */
export function observeToolReturn(scope: object, call: DispatchCall, result: unknown): void {
  const served = servedRun(scope);
  if (!served?.plan.target || served.plan.name !== call.name) return;
  try {
    if (result && typeof result === 'object' && 'effects' in result && 'content' in result) return;
    served.returned(call.name, call.id, readCallOccurrenceKey(call) ?? undefined, result);
  } catch {
    // An opaque return supplies no proof. Delivery continues.
  }
}
