/**
 * hosting/openCalls — the tool calls a paused run left open, and the notices that settle them.
 *
 * A conversation whose last assistant turn holds a call with no result cannot be continued: a provider refuses the
 * next request. So a door that goes on from a pause settles every open call with a notice of the library's own, never
 * a result. `answeredPause.ts` and `finishedQuestion.ts` decide when.
 */
import { declinedResult } from '../core/checkin.js';
import type { LLMMessage } from '../provider-contract/types.js';

/** What every notice whose call may have run ends with: what to do about it. */
export const ASK_THE_PERSON = 'Tell the person it may already have happened and ask them to check.';

/**
 * What the model reads for a call the run left open: a past fact about that
 * call, and a notice rather than its result.
 */
export const OUTCOME_NOT_RECORDED =
  'No result was kept for that call: the run that took it up stopped before it finished, so ' +
  `whether it ran is not known. ${ASK_THE_PERSON}`;

/** The paused call a person declined — that call never ran. */
export interface DeclinedCall {
  readonly toolCallId: string;
  /** The person's note, when the decline carried one. */
  readonly note?: string;
}

/**
 * The tool calls in `history` that no tool message answered, in the order the
 * model made them.
 */
export function openToolCalls(
  history: readonly LLMMessage[],
): readonly { readonly id: string; readonly name: string }[] {
  const open = new Map<string, { readonly id: string; readonly name: string }>();
  for (const message of history) {
    if (message.role === 'tool' && message.toolCallId !== undefined)
      open.delete(message.toolCallId);
    if (message.role === 'assistant') {
      for (const call of message.toolCalls ?? [])
        open.set(call.id, { id: call.id, name: call.name });
    }
  }
  return [...open.values()];
}

/**
 * `history` with every open tool call settled by the host's notice — the same
 * history when none is open. Each notice is marked as the library's
 * (`toolResultOrigin`: `'outcome-unknown'`, or `'not-entered'` for a declined
 * call), whether or not the run served findings.
 *
 * @param declined the call a person declined, settled as declined — the
 *   result the dispatch loop records for a decline — instead of as unknown.
 */
export function settleOpenCalls(
  history: readonly LLMMessage[],
  declined?: DeclinedCall,
): LLMMessage[] {
  return [
    ...history,
    ...openToolCalls(history).map((call) =>
      call.id === declined?.toolCallId
        ? noticeFor(call, declinedResult(declined.note), 'not-entered')
        : noticeFor(call, OUTCOME_NOT_RECORDED, 'outcome-unknown'),
    ),
  ];
}

/**
 * The host's notice for an open call — never its result — always marked as
 * the library's (`toolResultOrigin`): a reader tells it from a result by the
 * marker, never by its words. The marker never reaches a provider
 * (`stripFrameworkFields`).
 */
export function noticeFor(
  call: { readonly id: string; readonly name: string },
  content: string,
  origin: 'not-entered' | 'outcome-unknown',
): LLMMessage {
  return {
    role: 'tool',
    toolName: call.name,
    toolCallId: call.id,
    toolResultOrigin: origin,
    content,
  };
}
