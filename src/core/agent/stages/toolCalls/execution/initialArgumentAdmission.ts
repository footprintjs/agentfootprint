import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../../types.js';
import {
  recordInitialArgumentCheck,
  type InitialArgumentRefusal,
} from '../../../honesty/initialArgumentAdmissionRecord.js';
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
  readMembershipDecision,
  initialArgumentConstraintOf,
  type InitialArgumentAdmission,
  type InitialArgumentMembershipAdmission,
  type InitialArgumentConstraintInput,
} from '../../../../../tools/initialArgumentConstraint.js';
import type { ToolArgs } from '../../../../../tools/runChain.js';
import type { Tool } from '../../../../../tools/tools.js';
import type { PermissionChecker } from '../../../../../provider-contract/types.js';
import { argumentViewOf, carriesArgumentView } from '../../../../toolShownArgs.js';
import {
  askDeclaredCapabilities,
  type buildCapabilityQuestion,
} from '../access/capabilityQuestion.js';

type Registration = NonNullable<ReturnType<typeof initialArgumentConstraintOf>>;
type Identity = InitialArgumentConstraintInput['identity'];

export interface PreparedInitialArgumentAdmission {
  readonly args: ToolArgs;
  readonly registration: Registration;
  readonly receipt: InitialArgumentAdmission | InitialArgumentMembershipAdmission;
  readonly digest: string;
}

type Preparation =
  | PreparedInitialArgumentAdmission
  | { readonly reason: InitialArgumentRefusal; readonly revision?: string };

export function refuseResumedConstraint(
  scope: TypedScope<AgentState>,
  tool: Tool,
  links: Pick<ToolCallOperations, 'runFactsOf'>,
  key: CallOccurrenceKey | undefined,
): { result: string; error: true } | undefined {
  const registration = initialArgumentConstraintOf(tool);
  if (registration === undefined) return undefined;
  recordInitialArgumentCheck(scope, links.runFactsOf(scope)?.runId, key, {
    status: 'refused',
    reason: 'resumed-call',
    sourceId: registration.constraint.sourceId,
  });
  return { result: ARGUMENT_ADMISSION_UNAVAILABLE, error: true };
}

export function initialArgumentSnapshot(args: ToolArgs, registration: Registration): ToolArgs {
  const values = ownData(args);
  const declared = registration.constraint.additionalArguments === 'declared';
  if (
    !declared &&
    Object.values(values).some((value) => value !== null && typeof value === 'object')
  )
    throw new Error(ARGUMENT_ADMISSION_UNAVAILABLE);
  return copyJson(values, 8_192, true, declared ? 100 : 1) as ToolArgs;
}

/** Each argument must still be eligible for the tool's existing permission view. */
export function canShowInitialArguments(registration: Registration, args: ToolArgs): boolean {
  const tool = registration.receiver;
  if (!carriesArgumentView(tool)) return true;
  if (registration.constraint.additionalArguments === 'declared') return false;
  // The native view can probe an unchanged string to distinguish it from a
  // coincidentally equal placeholder. It cannot make that proof for other scalars.
  if (Object.values(args).some((value) => typeof value !== 'string')) return false;
  const view = argumentViewOf(tool, args, args);
  return view !== undefined && !view.uncertain && view.hiddenArgs.length === 0;
}

export function matchesInitialArgumentIdentity(expected: Identity, current?: Identity): boolean {
  return (
    expected.conversationId === current?.conversationId &&
    expected.tenant === current?.tenant &&
    expected.principal === current?.principal
  );
}

async function prepareInitialArgumentAdmission(input: {
  scope: object;
  registration: Registration;
  tool: Tool;
  registered: boolean;
  args: ToolArgs;
  authorize: (args: ToolArgs, identity: Identity) => Promise<boolean>;
  runId: string | undefined;
  identity: Identity | undefined;
  key: CallOccurrenceKey | undefined;
  signal: AbortSignal | undefined;
}): Promise<Preparation> {
  const { scope, registration, tool, runId, key, signal } = input;
  const constraint = registration.constraint;
  const { sourceId, argument, selectors: names = [] } = constraint;
  const runtimeStageId = nativeRuntimeStageId(scope);
  const { callOccurrenceKey } = callOccurrenceField(key);
  if (!input.registered || registration.schema !== tool.schema)
    return { reason: 'unsupported-route' };
  if (!runtimeStageId || !runId || input.identity === undefined || callOccurrenceKey === undefined)
    return { reason: 'identity-unavailable' };

  let reason: InitialArgumentRefusal = 'invalid-arguments';
  let revision: string | undefined;
  try {
    const args = initialArgumentSnapshot(input.args, registration);
    const value = args[argument];
    const identity = copyJson(input.identity, 4_096, true, 1) as Identity;
    if (
      typeof value !== 'string' ||
      !Object.hasOwn(args, argument) ||
      names.some(
        (name) =>
          !Object.hasOwn(args, name) || (args[name] !== null && typeof args[name] === 'object'),
      )
    )
      return { reason };
    const keys = Object.keys(args);
    if (keys.length !== names.length + 1) {
      if (registration.constraint.additionalArguments !== 'declared') return { reason };
      const properties = ownData(registration.schema.inputSchema.properties);
      if (keys.some((name) => !Object.hasOwn(properties, name))) return { reason };
    }
    reason = 'permission';
    if (!(await input.authorize(args, identity))) return { reason };
    reason = 'record-withheld';
    if (!canShowInitialArguments(registration, args)) return { reason };

    const selectors = Object.freeze(
      Object.fromEntries(names.map((name) => [name, args[name]])),
    ) as InitialArgumentConstraintInput['selectors'];
    throwIfAborted(signal);
    reason = 'source-unavailable';
    const query = Object.freeze({ identity, selectors });
    let reply: unknown;
    if ('membership' in constraint) {
      // A single candidate must still fit the original singleton-list ceiling.
      reason = 'invalid-arguments';
      copyJson([value], 4_096, false, 1);
      reason = 'source-unavailable';
      reply = await untilAborted(
        constraint.membership(Object.freeze({ ...query, value }), signal),
        signal,
      );
    } else {
      const read = constraint.read;
      reply = await untilAborted(read(query, signal), signal);
    }
    throwIfAborted(signal);
    const decision =
      'membership' in constraint ? readMembershipDecision(reply) : readAllowedArgumentValues(reply);
    throwIfAborted(signal);
    revision = decision.revision;
    if ('allowed' in decision && !decision.allowed.includes(value))
      return { reason: 'not-in-set', revision };

    reason = 'record-withheld';
    const receipt = Object.freeze({
      phase: 'initial' as const,
      identity,
      selectors,
      runId,
      runtimeStageId,
      callOccurrenceKey,
      toolName: tool.schema.name,
      sourceId,
      argument,
      value,
      ...decision,
    });
    const wire = JSON.stringify(receipt);
    if (JSON.stringify(retainedStateValue(scope, 'initialArgumentAdmission', receipt)) !== wire)
      return { reason, revision };
    return Object.freeze({ args, registration, receipt, digest: sha256Hex(wire) });
  } catch {
    throwIfAborted(signal);
    return { reason, revision };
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
  permissions: {
    checkPermission: (args: ToolArgs, identity: Identity) => Promise<void> | undefined;
    askCapability: ReturnType<typeof buildCapabilityQuestion>;
    permissionChecker: PermissionChecker | undefined;
  };
  runFactsOf: ToolCallOperations['runFactsOf'];
}): Promise<PreparedInitialArgumentAdmission | undefined> {
  const { scope, registration, tool, tc, batch, resolved, execution } = input;
  const { checkPermission, askCapability, permissionChecker } = input.permissions;
  const runId = input.runFactsOf(scope)?.runId;
  if (execution.denied || input.argumentGate.argsRejected) {
    recordInitialArgumentCheck(scope, runId, tc.callOccurrenceKey, {
      status: 'refused',
      reason: execution.denied ? 'permission' : 'pre-entry-refused',
      sourceId: registration.constraint.sourceId,
    });
    return undefined;
  }
  const admission = await prepareInitialArgumentAdmission({
    scope,
    registration,
    tool,
    args: input.callArguments.callArgs,
    key: tc.callOccurrenceKey,
    registered: resolved.party?.channel === 'registry' && execution.resultFinalizer === undefined,
    runId,
    identity: batch.runIdentity,
    signal: batch.env.signal,
    authorize: async (args, identity) => {
      await checkPermission(args, identity);
      if (permissionChecker !== undefined && tool.capabilities !== undefined) {
        await askDeclaredCapabilities(
          askCapability,
          permissionChecker,
          tool.capabilities,
          tc.name,
          execution,
          { args, identity },
        );
      }
      return !execution.denied;
    },
  });
  if (!('reason' in admission)) {
    // The argument source was read after the permission question above.
    execution.waitedSincePermission = true;
    return admission;
  }
  recordInitialArgumentCheck(scope, runId, tc.callOccurrenceKey, {
    status: 'refused',
    sourceId: registration.constraint.sourceId,
    ...admission,
  });
  if (!execution.denied) {
    input.argumentGate.argsRejected = true;
    input.outcome.error = true;
    input.outcome.result = ARGUMENT_ADMISSION_UNAVAILABLE;
  }
  return undefined;
}
