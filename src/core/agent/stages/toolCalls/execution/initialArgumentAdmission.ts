import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../../types.js';
import type {
  CallArguments,
  CallArgumentGate,
  CallExecution,
  CallResultCell,
} from '../contracts/callCells.js';
import type { DispatchCall } from '../contracts/batchCall.js';
import type { DispatchCallRunner } from '../contracts/dispatchCall.js';
import type { ToolCallOperations } from '../compose.js';
import { throwIfAborted, untilAborted } from '../../../../../lib/abort.js';
import { copyJson, ownData } from '../../../../../lib/boundedJson.js';
import { callOccurrenceField, type CallOccurrenceKey } from '../../../../../lib/callOccurrence.js';
import { sha256Hex } from '../../../../../lib/sha256.js';
import { nativeRuntimeStageId, retainedStateValue } from '../../../../../redaction/runRedaction.js';
import {
  ARGUMENT_ADMISSION_UNAVAILABLE,
  readAllowedArgumentValues,
  type initialArgumentConstraintOf,
  type InitialArgumentAdmission,
  type InitialArgumentConstraintInput,
} from '../../../../../tools/initialArgumentConstraint.js';
import type { ToolArgs } from '../../../../../tools/runChain.js';
import type { Tool } from '../../../../../tools/tools.js';

type Registration = NonNullable<ReturnType<typeof initialArgumentConstraintOf>>;

export interface PreparedInitialArgumentAdmission {
  readonly args: ToolArgs;
  readonly registration: Registration;
  readonly receipt: InitialArgumentAdmission;
  readonly digest: string;
}

export function flatArgumentSnapshot(args: ToolArgs): ToolArgs {
  const values = ownData(args);
  if (
    !Object.values(values).every(
      (value) =>
        value === null ||
        typeof value === 'string' ||
        typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value)),
    )
  )
    throw new Error(ARGUMENT_ADMISSION_UNAVAILABLE);
  return copyJson(values, 8_192, true, 1) as ToolArgs;
}

async function prepareInitialArgumentAdmission(input: {
  scope: object;
  registration: Registration;
  tool: Tool;
  registered: boolean;
  args: ToolArgs;
  authorize: (args: ToolArgs) => boolean | Promise<boolean>;
  runId: string | undefined;
  identity: InitialArgumentConstraintInput['identity'] | undefined;
  key: CallOccurrenceKey | undefined;
  signal: AbortSignal | undefined;
}): Promise<PreparedInitialArgumentAdmission | undefined> {
  const { scope, registration, tool, runId, key, signal } = input;
  const { sourceId, argument, selectors: names = [], read } = registration.constraint;
  const runtimeStageId = nativeRuntimeStageId(scope);
  const { callOccurrenceKey } = callOccurrenceField(key);
  if (
    !input.registered ||
    registration.schema !== tool.schema ||
    !runtimeStageId ||
    !runId ||
    input.identity === undefined ||
    callOccurrenceKey === undefined
  )
    return undefined;

  try {
    const args = flatArgumentSnapshot(input.args);
    const value = args[argument];
    if (
      typeof value !== 'string' ||
      Object.keys(args).length !== names.length + 1 ||
      names.some((name) => !Object.hasOwn(args, name)) ||
      !(await input.authorize(args))
    )
      return undefined;

    const identity = copyJson(
      input.identity,
      4_096,
      true,
      1,
    ) as InitialArgumentConstraintInput['identity'];
    const selectors = Object.freeze(
      Object.fromEntries(names.map((name) => [name, args[name]])),
    ) as InitialArgumentConstraintInput['selectors'];
    throwIfAborted(signal);
    const current = await untilAborted(
      read(Object.freeze({ identity, selectors }), signal),
      signal,
    );
    throwIfAborted(signal);
    const { revision, allowed } = readAllowedArgumentValues(current);
    if (!allowed.includes(value)) return undefined;

    const receipt: InitialArgumentAdmission = Object.freeze({
      phase: 'initial',
      identity,
      selectors,
      runId,
      runtimeStageId,
      callOccurrenceKey,
      toolName: tool.schema.name,
      sourceId,
      argument,
      value,
      revision,
      allowed,
    });
    const wire = JSON.stringify(receipt);
    if (JSON.stringify(retainedStateValue(scope, 'initialArgumentAdmission', receipt)) !== wire)
      return undefined;
    return Object.freeze({ args, registration, receipt, digest: sha256Hex(wire) });
  } catch {
    throwIfAborted(signal);
    return undefined;
  }
}

/** Prepare one opted-in call at the existing validation gate. */
export async function admitConstraint(input: {
  scope: TypedScope<AgentState>;
  registration: Registration;
  tool: Tool;
  tc: DispatchCall;
  batch: Parameters<DispatchCallRunner>[3];
  resolved: { party?: { channel: string } };
  callArguments: CallArguments;
  execution: CallExecution;
  outcome: CallResultCell;
  argumentGate: CallArgumentGate;
  checkPermission: (args: ToolArgs) => Promise<void> | undefined;
  runFactsOf: ToolCallOperations['runFactsOf'];
}): Promise<PreparedInitialArgumentAdmission | undefined> {
  const { scope, registration, tool, tc, batch, resolved, execution } = input;
  const admission = await prepareInitialArgumentAdmission({
    scope,
    registration,
    tool,
    args: input.callArguments.callArgs,
    key: tc.callOccurrenceKey,
    registered: resolved.party?.channel === 'registry' && execution.resultFinalizer === undefined,
    runId: input.runFactsOf(scope)?.runId,
    identity: batch.runIdentity,
    signal: batch.env.signal,
    authorize: async (effective) => {
      await input.checkPermission(effective);
      return !execution.denied;
    },
  });
  if (admission === undefined && !execution.denied) {
    input.argumentGate.argsRejected = true;
    input.outcome.error = true;
    input.outcome.result = ARGUMENT_ADMISSION_UNAVAILABLE;
  }
  return admission;
}
