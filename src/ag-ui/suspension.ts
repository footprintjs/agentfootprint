/**
 * suspension — the record a paused run leaves for its continuation (`AgUiSuspension`): read back from the store, and
 * matched to the interrupt a page answers.
 *
 * One pause hands out one interrupt, and only an answer that names it is taken. A sign-in is the exception. Resumed
 * before the person has signed in, it asks the same question again as a NEW interrupt, and the reply that carries it can
 * be lost. The page still holds the earlier one then, and would be refused for ever. So the record keeps the interrupts
 * the same call waited on before, and while the call waits for a SIGN-IN each of them answers it. That is safe because
 * such an answer carries no value: the sign-in is looked up again, or the person says no to this very call. A question
 * whose answer counts (an approval, a missing detail) takes its own interrupt only.
 */
import { CONSENT_PAUSE_KEY } from '../identity/consent.js';
import type { AgUiSuspension } from './types.js';

/** How many earlier interrupts one record keeps, the newest: a page that lost more replies than this in a row is refused. */
export const MAX_EARLIER_INTERRUPTS = 16;

/** Does an answer to `interruptId` answer the pause that waits? `pauseData` is what it asks, as the host keeps it. */
export function answersPause(
  waiting: AgUiSuspension,
  pauseData: unknown,
  interruptId: string,
): boolean {
  if (interruptId === waiting.interruptId) return true;
  const signIn = isRecord(pauseData) && CONSENT_PAUSE_KEY in pauseData;
  return signIn && waiting.earlierInterruptIds?.includes(interruptId) === true;
}

/** The interrupts that call `toolCallId` waited on before, when the pause this run continued (`before`) was about it. */
export function earlierInterrupts(
  before: AgUiSuspension | undefined,
  toolCallId: string | undefined,
): readonly string[] {
  if (before?.interruptId === undefined || toolCallId === undefined) return [];
  if (before.call?.toolCallId !== toolCallId) return [];
  return [...(before.earlierInterruptIds ?? []), before.interruptId].slice(-MAX_EARLIER_INTERRUPTS);
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const texts = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(isText);

/**
 * A stored suspension record, checked — the store holds bytes; a record that
 * is not one this adapter wrote is `undefined`, and nothing is matched to it.
 */
export function readAgUiSuspension(value: unknown): AgUiSuspension | undefined {
  if (!isRecord(value) || value.version !== 1 || !isText(value.runId)) return undefined;
  if (value.interruptId !== undefined && !isText(value.interruptId)) return undefined;
  if (value.earlierInterruptIds !== undefined && !texts(value.earlierInterruptIds))
    return undefined;
  if (typeof value.rootAgent !== 'boolean' || !Array.isArray(value.scopes)) return undefined;
  const call = value.call;
  if (
    call !== undefined &&
    (!isRecord(call) ||
      !isText(call.toolCallId) ||
      typeof call.client !== 'boolean' ||
      !texts(call.mount))
  )
    return undefined;
  for (const scope of value.scopes as unknown[]) {
    if (!isRecord(scope) || !texts(scope.mount) || !texts(scope.steps)) return undefined;
    if (!Array.isArray(scope.calls)) return undefined;
    for (const open of scope.calls as unknown[])
      if (!isRecord(open) || !isText(open.toolCallId) || typeof open.client !== 'boolean')
        return undefined;
    for (const field of ['subagentRunId', 'name', 'parentSubagentRunId', 'messageId'])
      if (scope[field] !== undefined && !isText(scope[field])) return undefined;
  }
  return value as unknown as AgUiSuspension;
}
