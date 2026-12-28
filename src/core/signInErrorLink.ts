/**
 * signInErrorLink — the link of a missing sign-in goes to the caller, and to nobody who only watches the run.
 *
 * Whoever holds the authorization URL can finish the sign-in (`identity/consent.ts`). A stage that throws an error with
 * that URL gives it to every recorder: the engine reports the error itself (`onError`, `onRunFailed`), to the recorders
 * of `runner.attach()` as well. So the stage throws the same failure WITHOUT the link, and the whole error waits here:
 *
 *  1. The stage throws {@link errorInChart}. Two errors have such a link: the one of a missing sign-in, in a flow
 *     (`core/terminalVerdict.ts`), and the one of a tool provider whose gateway needs a sign-in (`slots/discoverTools.ts`).
 *  2. Whoever called the run gets {@link errorForCaller}: from the runner (`runnerExecution.ts`), and from a chart that
 *     runs as a tool.
 *
 * An app can run an agent's chart with an executor of its own. Then the app is the caller, and nobody could give it the
 * link back: there the error keeps it. Who watches that executor is up to the app. `pausedSignInLink.ts` does the same
 * for the question of a sign-in.
 */
import { causesOf } from '../lib/errorCauses.js';

/** The scopes of the runs whose caller gets its error from this library. */
const ours = new WeakSet<object>();

/** What the caller gets, for each error that was thrown without its link. */
const whole = new WeakMap<Error, Error>();

/** Every scope of a run that hands its errors on with {@link errorForCaller}. */
export function givesLinksToCaller(scope: unknown): void {
  if (scope !== null && typeof scope === 'object') ours.add(scope);
}

/** `error` as a stage throws it. */
export function errorInChart(scope: object, error: unknown): unknown {
  return ours.has(scope) ? withoutLink(error) : error;
}

/** The same failure without the link, for a run that hands its errors on with {@link errorForCaller}. */
export function withoutLink<E>(error: E): E {
  const chain = causesOf(error);
  const last = chain.map(hasLink).lastIndexOf(true);
  const shown = chain.slice(0, last + 1).reduceRight<Error | undefined>((inner, one) => {
    const report = inner === undefined ? one : copyOf(one, 'cause', inner);
    return hasLink(report) ? copyOf(report, 'authorizationUrl', '') : report;
  }, undefined);
  if (shown === undefined) return error;
  whole.set(shown, error as Error);
  return shown as E;
}

/**
 * `error` as the caller of the run gets it. A flow reports a member's error as the cause of its own, and recorders have
 * those reports too: so the caller gets copies, with the whole error as their cause.
 */
export function errorForCaller(error: unknown): unknown {
  const chain = causesOf(error);
  for (const [at, shown] of chain.entries()) {
    const given = whole.get(shown);
    if (given !== undefined)
      return chain
        .slice(0, at)
        .reduceRight((inner, report) => copyOf(report, 'cause', inner), given);
  }
  return error;
}

function hasLink(error: Error): boolean {
  try {
    const { authorizationUrl } = error as { authorizationUrl?: unknown };
    return typeof authorizationUrl === 'string' && authorizationUrl !== '';
  } catch {
    return false;
  }
}

/** A copy of the same class with one property changed. What a class keeps beside its errors is not copied. */
function copyOf(error: Error, changed: 'authorizationUrl' | 'cause', value: unknown): Error {
  const copy = new Error(error.message);
  Object.setPrototypeOf(copy, Object.getPrototypeOf(error) as object);
  const own: PropertyDescriptorMap = Object.getOwnPropertyDescriptors(error);
  Object.defineProperties(copy, {
    ...own,
    stack: { value: error.stack, configurable: true, writable: true },
    [changed]: {
      value,
      configurable: true,
      writable: true,
      enumerable: own[changed]?.enumerable ?? false,
    },
  });
  return copy;
}
