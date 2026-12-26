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
  /** Throws when another resume used the saved pause up (`resume/answerOnce.ts` · `refuseUsedSignIn`). */
  readonly refuseUsed: () => void;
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
 *    rejects. The saved pause stays open both times. When another resume used it up meanwhile, this one is refused.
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
    throw endedBy(waiting, () => signInNotChecked(service, toolName));
  }
  if (waiting !== undefined) {
    const question = signInQuestion({ toolCallId: waiting.toolCallId, toolName }, consent);
    throw endedBy(waiting, () => deps.leaveSignInOpen(question, scope.$getEnv().signal));
  }
  deps.reportConsentOutstanding?.({ ...consent, tool: toolName, iteration });
  return { ok: false, result: modelRefusal(service) };
}

/** The error that ends this resume: `stillOpen`, unless another resume used the pause up while this one waited. */
function endedBy(waiting: WaitingSignIn, stillOpen: () => Error): Error {
  let error: Error;
  try {
    waiting.refuseUsed();
    error = stillOpen();
  } catch (used) {
    error = used as Error;
  }
  waiting.endWith(error);
  return error;
}

/**
 * The provider failed, so nobody knows whether the person signed in. The provider's own error is NOT attached: it can
 * hold a secret or the sign-in link, and an error that is thrown inside a chart reaches the console and every
 * recorder. Its message is in the event `agentfootprint.credential.failed`: a recorder sees that one on every runner,
 * and `.on()` only on an agent that runs by itself.
 */
function signInNotChecked(service: string, toolName: string): Error {
  const error = Object.assign(
    new Error(
      `[resume] the sign-in for '${service}' could not be checked, because the credential provider failed. ` +
        `'${toolName}' did not run, and nothing else did. The saved pause is still open: resume it again later. ` +
        `A recorder on this runner sees the reason, in the event agentfootprint.credential.failed.`,
    ),
    { code: 'ERR_SIGN_IN_NOT_CHECKED' as const },
  );
  error.name = 'SignInNotCheckedError';
  return error;
}
