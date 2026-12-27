/**
 * missingSignIn — a call of this turn needed a sign-in that is missing, so the turn is not done.
 *
 * The model was told, and it may finish the turn with an answer. That answer must not pass for a finished turn: the
 * tool never ran. So the turn ends with `CredentialConsentRequiredError`, by itself and in a flow:
 *
 *  - An agent that runs by itself raises it when its chart is done (`runtime/terminal/owner.ts`).
 *  - A member of a composition ends its chart without an answer ({@link endsWithoutAnswer}, asked by
 *    `stages/finalBranch.ts`). The composition reads the verdict off the member's state ({@link missingSignInVerdict})
 *    and raises the error before its next step, as for every refusal (`core-flow/childOutcome.ts`).
 *  - A chart that an app runs or mounts by hand has nobody who reads a verdict, so its last stage throws the error.
 *
 * TWO CARRIERS:
 *
 *  - The FACT is state (`AgentState.missingSignIns`), so it is still there after a pause for another question.
 *  - The LINK is not. State is the record, and whoever holds the authorization URL can finish the sign-in
 *    (`identity/consent.ts`). It stays in memory, beside the run: the composition's when there is one
 *    (`core/memberRun.ts` · `signInLinksOf`), else the agent's own. It leaves only on the error. So after a pause it is
 *    not known any more, and the error says so.
 */
import type { TypedScope } from 'footprintjs';
import { CredentialConsentRequiredError } from '../../identity/CredentialConsentRequiredError.js';
import { signInLinksOf, type SignInLinks } from '../memberRun.js';
import type { RunnerScopeValues } from '../runnerExecution.js';
import type { AgentRunValues } from './runValues.js';
import type { AgentState } from './types.js';

/** A sign-in that a call of this turn needed and did not get. It has no link: this is state. */
export interface MissingSignIn {
  readonly service: string;
  readonly sessionId: string;
  /** The tool that did not run. */
  readonly tool: string;
  /** The pass of the loop it was called in. */
  readonly iteration: number;
}

/** A turn that ended with a missing sign-in, as its composition carries it (`core/terminalVerdict.ts`). */
export interface MissingSignInVerdict {
  readonly kind: 'sign-in-missing';
  readonly missing: MissingSignIn;
  /** The composition's run, which holds the link. */
  readonly run: string;
}

type Scope = TypedScope<AgentState>;
type State = Readonly<Record<string, unknown>>;
type AgentRun = RunnerScopeValues<AgentRunValues>;

/** Whether a sign-in is missing. A turn that never missed one does not read the key. */
export function signInIsMissing(scope: Scope): boolean {
  return 'missingSignIns' in scope && (scope.missingSignIns?.length ?? 0) > 0;
}

/** A call did not run, because its sign-in is missing. The latest call of a service stands for it. */
export function noteMissingSignIn(
  scope: Scope,
  run: AgentRun,
  { authorizationUrl, ...missing }: MissingSignIn & { readonly authorizationUrl: string },
): void {
  const links = signInLinksOf(memberLinkIn(scope)) ?? run.value.signInLinks;
  links.set(linkKey(missing), authorizationUrl);
  const noted = signInIsMissing(scope) ? [...(scope.missingSignIns ?? [])] : [];
  const at = noted.findIndex((one) => one.service === missing.service);
  noted.splice(at < 0 ? noted.length : at, 1, missing);
  scope.missingSignIns = noted;
}

/** The provider issued a credential for `service`, so its sign-in is not missing any more. */
export function signInIsDone(scope: Scope, service: string): void {
  if (!signInIsMissing(scope)) return;
  const noted = scope.missingSignIns ?? [];
  const left = noted.filter((one) => one.service !== service);
  if (left.length < noted.length) scope.missingSignIns = left;
}

/** The first sign-in that a turn misses, read off the state its chart ended with. */
export function firstMissingSignIn(state: State): MissingSignIn | undefined {
  return (state as Partial<AgentState>).missingSignIns?.[0];
}

/** The verdict a member's composition carries, read off the same state. */
export function missingSignInVerdict(state: State): MissingSignInVerdict | undefined {
  const missing = firstMissingSignIn(state);
  if (missing === undefined) return undefined;
  const { service, sessionId, tool, iteration } = missing;
  return {
    kind: 'sign-in-missing',
    missing: { service, sessionId, tool, iteration },
    run: memberLinkIn(state) ?? '',
  };
}

/** The error a turn with a missing sign-in ends with. */
export function missingSignInError(
  missing: MissingSignIn,
  links: SignInLinks | undefined,
): CredentialConsentRequiredError {
  return new CredentialConsentRequiredError({
    ...missing,
    authorizationUrl: links?.get(linkKey(missing)) ?? '',
  });
}

/**
 * Whether the last stage of the agent's chart hands over no answer, because a sign-in is missing. False for an agent
 * that runs by itself: its own boundary raises the error.
 *
 * @throws CredentialConsentRequiredError in a chart that no composition mounted.
 */
export function endsWithoutAnswer(scope: Scope, run: AgentRun): boolean {
  if (run.own || !signInIsMissing(scope)) return false;
  if (memberLinkIn(scope) !== undefined) return true;
  throw missingSignInError((scope.missingSignIns ?? [])[0]!, run.value.signInLinks);
}

/** The link to the composition's run (`core/memberRun.ts`), or `undefined` for an agent that is no member of one. */
function memberLinkIn(state: object): string | undefined {
  const link = (state as Partial<AgentState>).memberRun?.link;
  return link === '' ? undefined : link;
}

/** Two members can miss the sign-in of one service, each with its own link. */
function linkKey({ service, sessionId }: MissingSignIn): string {
  return JSON.stringify([service, sessionId]);
}
