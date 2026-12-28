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
 *  - The LINK is not, and neither is the provider's id of that sign-in. State is the record, and whoever holds the
 *    authorization URL can finish the sign-in (`identity/consent.ts`). They stay in memory, beside the run: the
 *    composition's when there is one (`core/memberRun.ts` · `signInLinksOf`), else the agent's own. They leave only on
 *    the error. A saved pause does not keep them, and the error says so when it has none.
 */
import type { TypedScope } from 'footprintjs';
import { CredentialConsentRequiredError } from '../../identity/CredentialConsentRequiredError.js';
import { signInLinksOf, type SignInLink, type SignInLinks } from '../memberRun.js';
import type { RunnerScopeValues } from '../runnerExecution.js';
import { trackMissingSignIns } from './missingSignInCheckpoint.js';
import type { AgentRunValues } from './runValues.js';
import type { AgentState } from './types.js';

/** A sign-in that a call of this turn needed and did not get. It has no link: this is state. */
export interface MissingSignIn {
  /** Made here. The link is kept in memory under it, and it says nothing about the link. */
  readonly id: string;
  readonly service: string;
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

/** Whether a sign-in is missing. A turn that never missed one has no such key. */
export function signInIsMissing(scope: Scope): boolean {
  return 'missingSignIns' in scope && (scope.missingSignIns?.length ?? 0) > 0;
}

/** A call did not run, because its sign-in is missing. The latest call of a service stands for it. */
export function noteMissingSignIn(
  scope: Scope,
  run: AgentRun,
  { service, tool, iteration, authorizationUrl, sessionId }: Omit<MissingSignIn, 'id'> & SignInLink,
): void {
  const missing: MissingSignIn = { id: globalThis.crypto.randomUUID(), service, tool, iteration };
  const links = signInLinksOf(memberLinkIn(scope)) ?? run.value.signInLinks;
  links.set(missing.id, { authorizationUrl, sessionId });
  const noted = signInIsMissing(scope) ? [...(scope.missingSignIns ?? [])] : [];
  const at = noted.findIndex((one) => one.service === missing.service);
  noted.splice(at < 0 ? noted.length : at, 1, missing);
  writeMissing(scope, run, noted);
}

/**
 * The sign-in for `service` is not missing any more: the provider issued a credential, or the person was asked for that
 * sign-in and said no. A "no" to another question, such as a check-in, is no answer to it.
 */
export function signInIsOver(scope: Scope, run: AgentRun, service: string): void {
  if (!signInIsMissing(scope)) return;
  const noted = scope.missingSignIns ?? [];
  const left = noted.filter((one) => one.service !== service);
  if (left.length < noted.length) writeMissing(scope, run, left);
}

/** Every change of the list. A run that crashes needs it beside the state too (`missingSignInCheckpoint.ts`). */
function writeMissing(scope: Scope, run: AgentRun, missing: readonly MissingSignIn[]): void {
  scope.missingSignIns = missing;
  trackMissingSignIns(run.value.checkpointTracker, missing);
}

/** The first sign-in that a turn misses, read off the state its chart ended with. */
export function firstMissingSignIn(state: State): MissingSignIn | undefined {
  return (state as Partial<AgentState>).missingSignIns?.[0];
}

/** The verdict a member's composition carries, read off the same state. */
export function missingSignInVerdict(state: State): MissingSignInVerdict | undefined {
  const missing = firstMissingSignIn(state);
  if (missing === undefined) return undefined;
  const { id, service, tool, iteration } = missing;
  return {
    kind: 'sign-in-missing',
    missing: { id, service, tool, iteration },
    run: memberLinkIn(state) ?? '',
  };
}

/** The error a turn with a missing sign-in ends with. */
export function missingSignInError(
  { id, service, tool, iteration }: MissingSignIn,
  links: SignInLinks | undefined,
): CredentialConsentRequiredError {
  const { authorizationUrl, sessionId } = links?.get(id) ?? { authorizationUrl: '', sessionId: '' };
  return new CredentialConsentRequiredError({
    service,
    tool,
    iteration,
    authorizationUrl,
    sessionId,
  });
}

/** The error of a missing sign-in that `error` is, or that a composition reports with it (`cause`). */
export function signInErrorIn(error: unknown): CredentialConsentRequiredError | undefined {
  return causesOf(error).find(
    (one): one is CredentialConsentRequiredError => one instanceof CredentialConsentRequiredError,
  );
}

/** `error` and the errors it names as its cause, one after the other. */
export function causesOf(error: unknown): readonly Error[] {
  const chain = new Set<Error>();
  for (let at = error; at instanceof Error && !chain.has(at); at = causeIn(at)) chain.add(at);
  return [...chain];
}

/** An error of the app can refuse the read. That must not replace the failure that is being reported. */
function causeIn(error: Error): unknown {
  try {
    return error.cause;
  } catch {
    return undefined;
  }
}

/**
 * Whether the last stage of the agent's chart hands over no answer, because a sign-in is missing. False for an agent
 * that runs by itself: its own boundary raises the error.
 *
 * @throws CredentialConsentRequiredError in a chart that no composition mounted.
 */
export function endsWithoutAnswer(scope: Scope, run: AgentRun): boolean {
  const missing = run.own || !signInIsMissing(scope) ? undefined : scope.missingSignIns?.[0];
  if (missing === undefined) return false;
  if (memberLinkIn(scope) !== undefined) return true;
  throw missingSignInError(missing, run.value.signInLinks);
}

/** The link to the composition's run (`core/memberRun.ts`), or `undefined` for an agent that is no member of one. */
function memberLinkIn(state: object): string | undefined {
  const link = (state as Partial<AgentState>).memberRun?.link;
  return link === '' ? undefined : link;
}
