/**
 * What a composed child handed back: its ANSWER, or the terminal verdict its
 * chart ended on — and a child that ended on a verdict is a FAILED child.
 *
 * An agent ends some runs on a record in its state instead of a throw — a
 * reliability fail-fast, a policy halt, a denied message, a refused answer, a
 * missing sign-in — and only its own run boundary
 * (`core/agent/runtime/terminal/owner.ts · finalizeResult`) turns the record
 * into the typed error. A composition mounts the agent's CHART, so that
 * boundary never runs: the record stayed behind the mount and the composition
 * carried on as if the child had answered.
 *
 * A mount hands its outputMapper the chart's RESULT, or — when the chart
 * returned none — the child's whole state. Only the child knows which is
 * which: an agent's validated answer leaves as an object, and read as state it
 * looked like a refusal. So the child's own runner reads the outcome
 * (`core/terminalVerdict.ts` · `outcomeOf`): an answer from a result, a
 * verdict ONLY from state. A runner that does not read its own outcome hands
 * back its result as the answer, as it always did. Each composition then
 * fails the way it fails for any child:
 *
 * - Sequence, workflow(), Conditional and Loop hand a child's error on as it
 *   is: they carry the verdict onto their own state (`carryVerdict`) and raise
 *   the child's own error (`raiseChildVerdict`) before anything after the
 *   child runs.
 * - Parallel and graph() report failed children themselves, with the child's
 *   error (`childError`). They remember it and land no answer, only a mark
 *   (`landVerdict`), so the merge or the level join names the branch or node on
 *   every engine. Only a Parallel whose branches are all required throws it as
 *   well, so its fork can stop at once.
 *   What they remember is gone after a pause, so a missing sign-in is also kept
 *   on their state (`landVerdict`, `recallSignIns`).
 *
 * WHAT THE RECORD SHOWS OF A REFUSAL: its text can be hidden by the app's `redact`
 * policy. The engine hides the text of an error when the stage that throws it
 * READ something hidden, or something made from it. A carried verdict is read to
 * be raised, so it is covered. Parallel and graph() take the error from memory,
 * so they land a mark for a refused child and read it before they report, or
 * before they hand its text to the app's merge, which can throw it
 * (`landVerdict`, `readRefusalMarks`).
 */
import { signInErrorIn } from '../core/agent/missingSignIn.js';
import { causesOf } from '../lib/errorCauses.js';
import {
  readsItsOwnOutcome,
  terminalErrorOf,
  type ChildOutcome,
  type TerminalVerdict,
} from '../core/terminalVerdict.js';

/** The key a composition carries a child's verdict under, on its own state. */
const CHILD_VERDICT_KEY = 'childVerdict';

/** What a child's mount handed back, read by the child's own runner when it can. */
export function childOutcome(runner: unknown, sfOutput: unknown): ChildOutcome {
  return readsItsOwnOutcome(runner) ? runner.outcomeOf(sfOutput) : { answer: sfOutput };
}

/**
 * A verdict, to land on the composition's state WHOLE: carried in a
 * one-element array — a plain object would be merged field by field.
 */
export function carryVerdict(verdict: TerminalVerdict): {
  readonly [CHILD_VERDICT_KEY]: readonly [TerminalVerdict];
} {
  return { [CHILD_VERDICT_KEY]: [verdict] };
}

/**
 * Raise the child's own error when a carried verdict stands on this
 * composition's state. `read` is the composition's own read of a state key.
 */
export function raiseChildVerdict(read: (key: string) => unknown): void {
  const carried = read(CHILD_VERDICT_KEY) as readonly TerminalVerdict[] | undefined;
  const verdict = carried?.[0];
  if (verdict !== undefined) throw terminalErrorOf(verdict);
}

/** The key a Parallel or a graph() keeps the children under that miss a sign-in, on its own state. */
const CHILD_SIGN_INS_KEY = 'childSignIns';

/** The key a Parallel or a graph() marks its refused children under, on its own state. */
const CHILD_REFUSALS_KEY = 'childRefusals';

/** The composition's own read of its state, from the stage that is running. */
export interface StageReads {
  $getValue(key: string): unknown;
}

/**
 * What a refused child lands on the state of a Parallel or a graph(): the KIND of refusal, and never its text, which
 * the app can hide in its record. When the child's refusal is hidden, so is this mark, because it was made from it.
 * That is how the engine knows that a report of this child is hidden as well ({@link failedChildren}).
 *
 * A missing sign-in is landed whole. The caller can act on that one, so it must outlive a pause. It is the fact without
 * the link (`missingSignIn.ts`).
 */
export function landVerdict(id: string, verdict: TerminalVerdict): Record<string, unknown> {
  return {
    [CHILD_REFUSALS_KEY]: { [id]: verdict.kind },
    ...(verdict.kind === 'sign-in-missing' && { [CHILD_SIGN_INS_KEY]: { [id]: [verdict] } }),
  };
}

/**
 * After a pause: `remember` again the failed children that missed a sign-in, as their state says. Without a failed
 * child whose error is unknown it reads nothing.
 */
export function recallSignIns<Errors extends ReadonlyMap<string, unknown>>(
  scope: StageReads,
  failedIds: readonly string[],
  errors: Errors,
  remember: (errors: Errors, id: string, error: Error) => void,
): void {
  const unknown = failedIds.filter((id) => !errors.has(id));
  if (unknown.length === 0) return;
  const kept = scope.$getValue(CHILD_SIGN_INS_KEY) as
    | Readonly<Record<string, readonly TerminalVerdict[]>>
    | undefined;
  for (const id of unknown) {
    const verdict = kept !== undefined && Object.hasOwn(kept, id) ? kept[id]?.[0] : undefined;
    if (verdict !== undefined) remember(errors, id, childError(verdict));
  }
}

/** The error a child's verdict raises — the one its own run raises. */
export function childError(verdict: TerminalVerdict): Error {
  return terminalErrorOf(verdict);
}

/** The reports of a failed child whose own error is not known. */
const withoutReason = new WeakSet<Error>();

/** For a stage that can throw what a refused child said: the engine hides that error in the record when the mark is. */
export function readRefusalMarks(scope: StageReads): void {
  scope.$getValue(CHILD_REFUSALS_KEY);
}

/**
 * The error that reports failed children. Its `cause` is the first failed child's own error, when it is known. A
 * missing sign-in goes before the others, because the caller can act on it and only that error has the link.
 *
 * It reads the marks of the refused children first, in the stage that throws the report. The report quotes what they
 * said, so the engine hides its text in the record when one of them is hidden. The caller still gets the whole error.
 */
export function failedChildren(
  scope: StageReads,
  message: string,
  failedIds: readonly string[],
  errors: ReadonlyMap<string, { readonly raw: unknown }>,
): Error {
  readRefusalMarks(scope);
  const raised = failedIds.map((id) => errors.get(id)?.raw).filter((raw) => raw !== undefined);
  const cause = raised.find((raw) => signInErrorIn(raw) !== undefined) ?? raised[0];
  const report = new Error(message, cause === undefined ? undefined : { cause });
  if (failedIds.some((id) => !errors.has(id))) withoutReason.add(report);
  return report;
}

/**
 * Whether `error` reports a failed child, however deep, and nobody knows why that one failed (it says `unknown
 * error`). Asked by a host, which must not take such a failure for one it knows (`hosting/finishedQuestion.ts`).
 */
export function lostAReason(error: unknown): boolean {
  return causesOf(error).some((one) => withoutReason.has(one));
}
