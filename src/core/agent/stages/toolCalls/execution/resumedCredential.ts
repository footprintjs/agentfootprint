import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../../types.js';
import type { Tool } from '../../../../../tools/tools.js';
import type { Credential } from '../../../../../identity/types.js';
import type { ToolCallsHandlerDeps } from '../contracts/handlerDeps.js';
import type { ToolCredentialsOperations } from '../contracts/operations/credentials.js';
import type { ToolSecurityEmitter } from '../../../toolSecurityEvents.js';
import { modelRefusal, type ConsentRequest } from '../../../../../identity/consent.js';
import { signInQuestion } from '../../../../signInStillOpen.js';
import { errorClassOf } from '../decorators/reportingCredentials.js';

/** The call whose own sign-in question this resume answers. */
export interface WaitingSignIn {
  readonly toolCallId: string;
  /** This resume ends with `error`, which is no result of the call. Called before the error is thrown. */
  readonly endWith: (error: Error) => void;
}

/**
 * Reacquire declared credentials after the resumed call passes today's gates.
 *
 * Without one the call does not run. What happens then depends on the question that was answered:
 *
 *  - The sign-in itself (`waiting`): the question is not over, so the resume ends here and nothing goes on
 *    (`core/signInStillOpen.ts`). Not signed in: the question is asked again. The provider failed: `resume()`
 *    rejects. The saved pause stays open both times.
 *  - A check-in or an `ask`: the person's decision is used already, so that question is over. A step that resumes
 *    cannot ask a new one, so the model reads the link-free refusal and the run goes on. When the model calls the
 *    tool again, that call can ask. The consent goes out on the side channel, so the turn cannot end quietly.
 */
export async function resumedCredential(
  scope: TypedScope<AgentState>,
  deps: Pick<
    ToolCallsHandlerDeps,
    'clearConsentOutstanding' | 'reportConsentOutstanding' | 'leaveSignInOpen'
  >,
  credentialsIn: ToolCredentialsOperations['credentialsIn'],
  tool: Tool,
  toolName: string,
  iteration: number,
  emitSecurity: ToolSecurityEmitter,
  waiting?: WaitingSignIn,
): Promise<{ ok: true; credential?: Credential } | { ok: false; result: string }> {
  const need = tool.needs;
  if (!need) return { ok: true };
  const service = need.credential;
  const runIdentity = scope.runIdentity as
    | { tenant?: string; principal?: string; conversationId: string }
    | undefined;
  emitSecurity('agentfootprint.credential.requested', {
    service,
    ...(need.mode && { mode: need.mode }),
  });
  let consent: ConsentRequest;
  try {
    const cred = await credentialsIn(scope, service).getCredential({
      service,
      ...(need.scopes && { scopes: need.scopes }),
      ...(need.mode && { mode: need.mode }),
      ...(runIdentity && {
        identity: {
          ...(runIdentity.principal && { principal: runIdentity.principal }),
          ...(runIdentity.tenant && { tenant: runIdentity.tenant }),
        },
      }),
    });
    if (cred.status === 'issued') {
      emitSecurity('agentfootprint.credential.acquired', {
        service,
        kind: cred.credential.kind,
        ...(cred.expiresAt !== undefined && { expiresAt: cred.expiresAt }),
      });
      // The consent that was outstanding for this service has been given.
      deps.clearConsentOutstanding?.(service);
      return { ok: true, credential: cred.credential };
    }
    emitSecurity('agentfootprint.credential.authorization_required', {
      service,
      sessionId: cred.sessionId,
    });
    consent = { service, authorizationUrl: cred.authorizationUrl, sessionId: cred.sessionId };
  } catch (credErr) {
    const reason = credErr instanceof Error ? credErr.message : String(credErr);
    emitSecurity('agentfootprint.credential.failed', {
      service,
      reason,
      tool: toolName,
      ...(errorClassOf(credErr) !== undefined && { errorClass: errorClassOf(credErr) }),
    });
    if (waiting === undefined)
      return { ok: false, result: `credential error for '${service}': ${reason}` };
    throw endWith(waiting, signInNotChecked(service, toolName, credErr));
  }
  if (waiting !== undefined) {
    // A caller who is gone is told so by the engine. Nothing is asked again then.
    scope.$getEnv().signal?.throwIfAborted();
    const question = signInQuestion({ toolCallId: waiting.toolCallId, toolName }, consent);
    throw endWith(waiting, deps.leaveSignInOpen(question));
  }
  deps.reportConsentOutstanding?.({ ...consent, tool: toolName, iteration });
  return { ok: false, result: modelRefusal(service) };
}

function endWith(waiting: WaitingSignIn, error: Error): Error {
  waiting.endWith(error);
  return error;
}

/** The provider failed, so nobody knows whether the person signed in. Its own words are on the `cause` only. */
function signInNotChecked(service: string, toolName: string, cause: unknown): Error {
  const error = Object.assign(
    new Error(
      `[resume] the sign-in for '${service}' could not be checked, because the credential provider failed. ` +
        `'${toolName}' did not run, and nothing else did. The saved pause is still open: resume it again later.`,
      { cause },
    ),
    { code: 'ERR_SIGN_IN_NOT_CHECKED' as const },
  );
  error.name = 'SignInNotCheckedError';
  return error;
}
