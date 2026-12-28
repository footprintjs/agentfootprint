/**
 * CredentialConsentRequiredError — typed error thrown by `run()`, `resume()` and
 * `resumeOnError()` when a turn finished while a tool's DECLARED credential was never obtained,
 * because the model was told instead of the run pausing
 * (`onAuthorizationRequired: 'tell-model'`). An agent that runs by itself
 * throws it, and so does every flow the agent is a step of, before the flow's
 * next step runs (`core/agent/missingSignIn.ts`).
 *
 * Pattern: Typed Error (parallel to `PolicyHaltError` / `MessageDeniedError`).
 * Role:    The honesty terminal for the non-pausing mode. `'tell-model'` lets
 *          the model adapt in-loop after a consent block — but a turn that
 *          returned a plain answer string would be claiming a completion it
 *          did not earn, because the tool never ran. `AgentOutput` is a bare
 *          string with nowhere to hang "…and a consent is still outstanding",
 *          so the fact is surfaced as an error instead of being dropped.
 * Emits:   N/A (this file DEFINES the class; `agentfootprint.credential.
 *          authorization_required` fires from the toolCalls handler at the
 *          moment the block resolves, and carries `{ service, sessionId }`
 *          only — never the URL).
 *
 * **The `authorizationUrl` on this error is a bearer capability.** It carries a
 * session-correlating `state` parameter: whoever holds the URL can complete the
 * consent flow. It reaches the caller HERE and on `PendingAsk` under
 * `'pause'` — and deliberately nowhere else. It is never written to the
 * conversation, the snapshot, the narrative, the typed event stream, or a
 * recording. Treat it like the token it stands in for: hand it to the person
 * who must click it, and do not log it.
 *
 * In a flow the error is thrown inside a chart, so recorders get it before the
 * caller does. They get another object: the same failure, with an empty URL and
 * an empty session id. The caller gets the one that has both
 * (`core/signInErrorLink.ts`). An app that runs an agent's chart with an
 * executor of its own is that caller, so there the error keeps them, and that
 * executor's recorders get them too.
 *
 * On the caller's error the URL is no field, and neither is the session id.
 * They are kept beside it, and only code that reads `error.authorizationUrl` or
 * `error.sessionId` gets them: printing the error, or turning it into JSON, does
 * not show them.
 *
 * Under the default `onAuthorizationRequired: 'pause'` the run pauses at the
 * block instead, and the same three fields ride `PendingAsk`. This error is
 * left for the case that cannot pause: another question was answered first (a
 * check-in, an `ask`, a missing detail), and then the sign-in was missing.
 *
 * @example
 *   try {
 *     await agent.run({ message: 'pay invoice INV-42' });
 *   } catch (e) {
 *     if (e instanceof CredentialConsentRequiredError) {
 *       // Show the URL to the PERSON. Never log it.
 *       await notifyUser(e.service, e.authorizationUrl);
 *     } else {
 *       throw e;
 *     }
 *   }
 */

export interface CredentialConsentRequiredContext {
  /** Downstream service id the tool declared, e.g. 'github', 'billing'. */
  readonly service: string;
  /** The 3LO consent URL. A BEARER CAPABILITY — see the class note. Empty when it is not known any more. */
  readonly authorizationUrl: string;
  /** Correlates the authorization session with the provider. Empty when it is not known any more. */
  readonly sessionId: string;
  /** The tool whose declared credential was refused. */
  readonly tool: string;
  /** ReAct iteration the block fired on. */
  readonly iteration: number;
}

/** What finishes the sign-in of each error, beside it and never on it. */
const signIns = new WeakMap<CredentialConsentRequiredError, CredentialConsentRequiredContext>();

export class CredentialConsentRequiredError extends Error {
  readonly code = 'ERR_CREDENTIAL_CONSENT_REQUIRED' as const;
  readonly service: string;
  readonly tool: string;
  readonly iteration: number;

  constructor(ctx: CredentialConsentRequiredContext) {
    // The MESSAGE deliberately omits the URL. An error message is the one
    // string that reliably reaches a log line, and this class exists to keep
    // a capability out of logs.
    super(
      `Authorization required for '${ctx.service}' (tool='${ctx.tool}', ` +
        `iteration=${ctx.iteration}). That call did not run. ` +
        (ctx.authorizationUrl !== ''
          ? `Read \`error.authorizationUrl\` to send the person to consent.`
          : `The consent URL is not known here: a saved run does not keep it. A new run gets a new one.`),
    );
    this.name = 'CredentialConsentRequiredError';
    this.service = ctx.service;
    this.tool = ctx.tool;
    this.iteration = ctx.iteration;
    signIns.set(this, ctx);
  }

  /**
   * The 3LO consent URL. A BEARER CAPABILITY — see the class note. Empty when
   * it is not known any more: a saved run does not keep it, so a run that
   * paused for another question after the block, or that crashed and went on
   * with `resumeOnError`, ends without it, unless the sign-in was asked for
   * again. A new run gets a new one. Also empty on the error that a recorder
   * gets: only the caller of the run gets the URL.
   */
  get authorizationUrl(): string {
    return signIns.get(this)?.authorizationUrl ?? '';
  }

  /** Correlates the authorization session with the provider. Empty when the URL is. */
  get sessionId(): string {
    return signIns.get(this)?.sessionId ?? '';
  }
}
