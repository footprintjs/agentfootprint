import type { buildCallStart } from './callStart.js';
import type { buildToolArtifactsOperations } from './artifactsOperations.js';
import type { CallArguments, CallResultCell } from '../contracts/callCells.js';
import type { CallArtifactInputs } from '../contracts/invocationInputs.js';
import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../../types.js';
import type { DispatchCall } from '../contracts/batchCall.js';
import type { LLMMessage } from '../../../../../provider-contract/types.js';
import { captureArtifactRedemption } from './artifactSourceLink.js';

type CallStartFacts = ReturnType<ReturnType<typeof buildCallStart>['beginDispatchCall']>;

interface AdmitWantedArgumentsFrame {
  readonly resolveWantsAtDispatch: ReturnType<
    typeof buildToolArtifactsOperations
  >['resolveWantsAtDispatch'];
  readonly tc: DispatchCall;
  readonly runId: string | undefined;
  readonly callIndex: number;
  readonly proposedArgs: DispatchCall['args'] | undefined;
  readonly history: readonly LLMMessage[];
  readonly tool: NonNullable<CallStartFacts['tool']>;
  readonly callArguments: CallArguments;
  readonly wanted: CallArtifactInputs;
  readonly canDisclose?: (effectiveArgs: CallArguments['callArgs']) => boolean | Promise<boolean>;
  readonly outcome: CallResultCell;
}

/** Existing wantedArguments body; original guard and native pause return stay with the handler. */
export async function admitWantedArguments(
  scope: TypedScope<AgentState>,
  frame: AdmitWantedArgumentsFrame,
) {
  const capture = captureArtifactRedemption(scope, frame);
  // One copy for the load and for the later permission question: a before-tool rule can still hold the live object.
  const references = { ...frame.callArguments.callArgs };
  const resolution = await frame.resolveWantsAtDispatch(
    scope,
    frame.tc.name,
    frame.tool.wants!,
    references,
    frame.tool.schema.inputSchema,
    capture?.recordRef,
    {
      toolCallId: frame.tc.id,
      callOccurrenceKey: frame.tc.callOccurrenceKey,
      canDisclose: frame.canDisclose,
    },
  );
  if (resolution.ok) {
    frame.wanted.referenceArgs = references;
    frame.callArguments.callArgs = resolution.args;
    frame.wanted.wantedMeta = resolution.wanted;
    if (resolution.permissionCurrent) frame.wanted.permissionCurrent = resolution.permissionCurrent;
    if (resolution.ownerCurrent) frame.wanted.ownerCurrent = resolution.ownerCurrent;
    capture?.commit(resolution.wanted);
  } else {
    frame.wanted.wantsBlocked = true;
    frame.outcome.error = true;
    frame.outcome.result = resolution.refusal;
  }
}
