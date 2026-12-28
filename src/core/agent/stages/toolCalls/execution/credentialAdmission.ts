import type { buildCallStart } from './callStart.js';
import type { buildDispatchContext } from '../batch/dispatchContext.js';
import type { buildToolCredentialsOperations } from './credentialsOperations.js';
import type { CallCredentialInput } from '../contracts/invocationInputs.js';
import { type AuthorizationRequiredMode, modelRefusal } from '../../../../../identity/consent.js';
import { signInQuestion } from '../../../../signInStillOpen.js';
import type { CallArguments, CallResultCell } from '../contracts/callCells.js';
import type { buildToolScriptsOperations } from '../evidence/scriptsOperations.js';
import type { InputsDispatch } from '../contracts/inputsDispatch.js';
import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../../types.js';
import { commitSettledToolHistory } from '../../../honesty/settledToolCalls.js';
import { recordInitialArgumentCheck } from '../../../honesty/initialArgumentAdmissionRecord.js';
import type { ToolCallsHandlerDeps } from '../contracts/handlerDeps.js';
import { errorClassOf } from '../decorators/reportingCredentials.js';
import type { DispatchCall } from '../contracts/batchCall.js';
import { pauseGatePolicy } from '../access/resumePolicyRecord.js';
import { takeArguments } from '../../../innerCallArguments.js';
import { signInIsOver } from '../../../missingSignIn.js';
import type { ToolResourcesOperations } from '../contracts/operations/resources.js';
import {
  ARGUMENT_ADMISSION_UNAVAILABLE,
  type InitialArgumentAdmission,
} from '../../../../../tools/initialArgumentConstraint.js';
import { matchesInitialArgumentIdentity } from './initialArgumentAdmission.js';
import { mintAnswerRecord } from '../../../../answerRecord.js';

type CallStartFacts = ReturnType<ReturnType<typeof buildCallStart>['beginDispatchCall']>;
type DispatchContext = ReturnType<
  ReturnType<typeof buildDispatchContext>['prepareDispatchContext']
>;

interface AdmitToolCredentialFrame {
  readonly emitSecurity: CallStartFacts['emitSecurity'];
  readonly need: NonNullable<NonNullable<CallStartFacts['tool']>['needs']>;
  readonly credentialsIn: ReturnType<typeof buildToolCredentialsOperations>['credentialsIn'];
  readonly runIdentity: DispatchContext['runIdentity'];
  readonly initialAdmission:
    | Pick<InitialArgumentAdmission, 'runId' | 'identity' | 'sourceId' | 'revision'>
    | undefined;
  readonly runFactsOf: ToolResourcesOperations['runFactsOf'];
  readonly authorization: CallCredentialInput;
  readonly onAuthorizationRequired: AuthorizationRequiredMode;
  readonly oneQuestionAsked: boolean;
  readonly newHistory: DispatchContext['newHistory'];
  readonly tc: DispatchCall;
  readonly startMs: CallStartFacts['startMs'];
  readonly callArguments: CallArguments;
  readonly resolved: CallStartFacts['resolved'];
  readonly fileScript: ReturnType<typeof buildToolScriptsOperations>['fileScript'];
  readonly tool: CallStartFacts['tool'];
  readonly iteration: number;
  readonly proposedProgram: CallStartFacts['proposedProgram'];
  readonly programOfCall: ReturnType<typeof buildToolScriptsOperations>['programOfCall'];
  readonly outcome: CallResultCell;
  readonly askedLayer: InputsDispatch | undefined;
  readonly resolution: ReturnType<ReturnType<InputsDispatch['resolutionsFor']>['get']>;
}

const staleCredentialIdentity = Symbol();

function refuseStaleIdentity(scope: TypedScope<AgentState>, frame: AdmitToolCredentialFrame) {
  const admitted = frame.initialAdmission;
  if (admitted === undefined) return false;
  const current = frame.runFactsOf(scope);
  if (
    admitted.runId === current?.runId &&
    matchesInitialArgumentIdentity(admitted.identity, current.identity)
  )
    return false;
  frame.authorization.credentialBlocked = true;
  frame.outcome.error = true;
  frame.outcome.result = ARGUMENT_ADMISSION_UNAVAILABLE;
  recordInitialArgumentCheck(
    scope,
    current?.runId === admitted.runId ? admitted.runId : undefined,
    frame.tc.callOccurrenceKey,
    {
      status: 'refused',
      reason: 'identity-changed',
      sourceId: admitted.sourceId,
      revision: admitted.revision,
    },
  );
  return true;
}

/**
 * Declare-and-push: resolve the tool's declared credential BEFORE
 * invoking, and inject it as ctx.credential. On consent-required or
 * failure, surface the reason to the LLM (tool result) + emit; the
 * tool does NOT run (fail-closed — never half-authed; a denial that
 * throws is surfaced, not retried).
 */
export async function admitToolCredential(
  scope: TypedScope<AgentState>,
  deps: Pick<
    ToolCallsHandlerDeps,
    'noteMissingSignIn' | 'permissionChecker' | 'toolMiddleware' | 'withholdLink'
  >,
  frame: AdmitToolCredentialFrame,
) {
  if (refuseStaleIdentity(scope, frame)) return undefined;
  frame.emitSecurity('agentfootprint.credential.requested', {
    service: frame.need.credential,
    ...(frame.need.mode && { mode: frame.need.mode }),
  });
  try {
    const checkBeforeSend =
      frame.initialAdmission === undefined
        ? undefined
        : () => {
            if (refuseStaleIdentity(scope, frame)) throw staleCredentialIdentity;
          };
    const credentials = frame.credentialsIn(scope, frame.need.credential, checkBeforeSend);
    const identity = frame.initialAdmission?.identity ?? frame.runIdentity;
    const cred = await credentials.getCredential({
      service: frame.need.credential,
      ...(frame.need.scopes && { scopes: frame.need.scopes }),
      ...(frame.need.mode && { mode: frame.need.mode }),
      ...(identity && {
        identity: {
          ...(identity.principal && { principal: identity.principal }),
          ...(identity.tenant && { tenant: identity.tenant }),
        },
      }),
    });
    if (cred.status === 'issued') {
      frame.authorization.resolvedCredential = cred.credential;
      frame.emitSecurity('agentfootprint.credential.acquired', {
        service: frame.need.credential,
        kind: cred.credential.kind,
        ...(cred.expiresAt !== undefined && { expiresAt: cred.expiresAt }),
      });
      signInIsOver(scope, frame.need.credential);
    } else {
      frame.authorization.credentialBlocked = true;
      // The event has ALWAYS carried `{ service, sessionId }` and
      // never the URL (6.11.0's contract). That was right; what was
      // wrong was the tool-result string below, which carried the URL
      // to the one party that cannot click it and to every channel
      // built to preserve tool output.
      frame.emitSecurity('agentfootprint.credential.authorization_required', {
        service: frame.need.credential,
        sessionId: cred.sessionId,
      });
      // In a batch whose one human question was the inputs layer's
      // ask, there is no second pause to give: the model is told, as
      // under `'tell-model'` (`oneQuestionAsked`).
      if (frame.onAuthorizationRequired === 'pause' && !frame.oneQuestionAsked) {
        const pending = takeArguments(frame.callArguments.chainedArgs);
        if (pending.kind !== 'copied') {
          frame.outcome.error = true;
          frame.outcome.result = `Tool '${frame.tc.name}' could not safely store its arguments for consent.`;
          return undefined;
        }
        // Consent is unfinished work, and unfinished work is a pause
        // — the same wire the check-in gate and a middleware `ask`
        // ride. Commit partial state so resume() finds history
        // intact; the proposed args ride the checkpoint so the tool
        // can run once the person has consented.
        commitSettledToolHistory(scope, frame.newHistory);
        scope.pausedToolCallId = frame.tc.id;
        scope.pausedToolName = frame.tc.name;
        scope.pausedToolStartMs = frame.startMs;
        scope.pausedCredential = true;
        scope.pausedCredentialArgs = pending.args;
        scope.pausedCredentialService = frame.need.credential;
        // The resume runs the call, so the pause can be used once (`resume/answerOnce.ts`).
        scope.pausedRequest = mintAnswerRecord();
        scope.pausedGatePolicy = pauseGatePolicy(deps, {
          gate: 'credential',
          toolCallId: frame.tc.id,
          iteration: frame.iteration,
        });
        // Same carrier as the middleware-ask pause (9.92.0).
        if (frame.resolved.party !== undefined) scope.pausedToolParty = frame.resolved.party;
        // Open until the person consents: `submitted`, without the text.
        frame.fileScript(scope, {
          tool: frame.tool,
          toolName: frame.tc.name,
          toolCallId: frame.tc.id,
          iteration: frame.iteration,
          proposed: frame.proposedProgram,
          submitted: frame.programOfCall(frame.tool, frame.callArguments.callArgs),
          settlement: 'not-entered',
          paused: true,
        });
        // A defined return value triggers the footprintjs pause; this
        // object becomes the checkpoint's pauseData, and standingAgent's
        // describePause hands it to the caller as `PendingAsk`.
        // `CONSENT_PAUSE_KEY` is what lets `pause.request` withhold
        // the URL from the event stream by name. The engine reports this
        // object too, so the URL itself waits beside the run.
        const question = signInQuestion(
          { toolCallId: frame.tc.id, toolName: frame.tc.name },
          {
            service: frame.need.credential,
            authorizationUrl: cred.authorizationUrl,
            sessionId: cred.sessionId,
          },
        );
        return deps.withholdLink?.(question) ?? question;
      }
      // `'tell-model'`: the model reads a refusal naming the service
      // and never the URL, and may route around the block. The turn
      // cannot report a clean completion: the missing sign-in is noted, and
      // the turn ends with an error (`missingSignIn.ts`).
      frame.outcome.error = true;
      frame.outcome.result = modelRefusal(frame.need.credential);
      // Under `'pause'`, reached only in the batch that asked: the
      // person's answers the call carried are kept, so a call the
      // model proposes again runs with them and pauses for consent
      // in a batch that asked nothing (its sentence stays the
      // credential's own — the service is the subject).
      if (frame.onAuthorizationRequired === 'pause') {
        frame.askedLayer?.keepAnswers(
          scope,
          frame.tc.name,
          frame.resolution,
          frame.tool,
          frame.callArguments.callArgs,
        );
      }
      deps.noteMissingSignIn?.(scope, {
        service: frame.need.credential,
        authorizationUrl: cred.authorizationUrl,
        sessionId: cred.sessionId,
        tool: frame.tc.name,
        iteration: frame.iteration,
      });
    }
  } catch (credErr) {
    if (credErr === staleCredentialIdentity) return undefined;
    frame.authorization.credentialBlocked = true;
    frame.outcome.error = true;
    const reason = credErr instanceof Error ? credErr.message : String(credErr);
    frame.emitSecurity('agentfootprint.credential.failed', {
      service: frame.need.credential,
      reason,
      tool: frame.tc.name,
      ...(errorClassOf(credErr) !== undefined && { errorClass: errorClassOf(credErr) }),
    });
    frame.outcome.result = `credential error for '${frame.need.credential}': ${reason}`;
  }
  return undefined;
}
