/**
 * hosting/askedPause — what a stored pause asked, and the id it can be used under, once.
 *
 * `answeredPause.ts` decides what becomes of a stored pause after an answer to it. The facts it decides on are read
 * here, from what was asked and from the paused run's own state.
 */
import { assistantToolTurn } from '../core/agent/stages/toolCalls/batch/assistantTurn.js';
import { hasUnreadableRequest } from '../core/answerRecord.js';
import { pausedStateOf } from '../core/consentPauseState.js';
import { pausedRequestIdOf } from '../core/consentRequest.js';
import { isSamePause } from '../core/signInStillOpen.js';
import type { ResumeRefusalGate, RunnerPauseOutcome } from '../core/pause.js';
import type { AgentRunCheckpoint } from '../core/runCheckpoint.js';
import type { LLMMessage } from '../provider-contract/types.js';
import type { PausedRun } from './types.js';

/** What the pause was waiting for: from what was asked, and for a sign-in from the paused run's state. */
export function gateOf({ pending, checkpoint }: PausedRun): ResumeRefusalGate {
  if (pending.ask !== undefined) return 'ask';
  if (pending.awaitingInput !== undefined) return 'input';
  return pausedStateOf(checkpoint)?.pausedCredential === true ? 'credential' : 'checkIn';
}

/**
 * The id a stored pause can be used under, once: the request of a consent pause, or the record of a pause for a
 * missing detail or a sign-in (`core/answerRecord.ts`). `undefined` for any other pause.
 */
export function askedRequestOf(paused: PausedRun): string | undefined {
  return (
    paused.pending.checkIn?.id ?? paused.pending.ask?.id ?? pausedRequestIdOf(paused.checkpoint)
  );
}

/**
 * Whether the record of a pause for a missing detail or a sign-in was damaged in the store. Nobody can tell then
 * whether the pause was used, so no answer can reach it.
 */
export function hasDamagedRecord(paused: PausedRun): boolean {
  const gate = gateOf(paused);
  return (gate === 'input' || gate === 'credential') && hasUnreadableRequest(paused.checkpoint);
}

/**
 * The conversation to keep for the question a resume came back with, when that is the one it was asked to answer:
 * a form that is still missing a value, or a sign-in that is not done yet. The resume ran nothing then, so the
 * runner has no conversation of its own to offer. `undefined` when the question is another one.
 */
export function conversationStillAsking(
  outcome: RunnerPauseOutcome,
  answered: PausedRun | undefined,
): AgentRunCheckpoint | undefined {
  if (answered === undefined) return undefined;
  const form = outcome.awaitingInput?.requestId;
  const stillAsking =
    (form !== undefined && form === answered.pending.awaitingInput?.requestId) ||
    isSamePause(outcome.checkpoint, answered.checkpoint);
  return stillAsking ? answered.conversation : undefined;
}

/**
 * The conversation as of the pause, with the calls that waited in it. A missing detail is asked before its
 * batch is written into the conversation, so that turn is added here, as the batch itself writes it. Without it
 * the model would not read that those calls may have run, and could make them again.
 */
export function historyWithBatch(paused: PausedRun): readonly LLMMessage[] {
  const { history } = paused.conversation;
  if (paused.pending.awaitingInput === undefined || askedRequestOf(paused) === undefined)
    return history;
  const state = pausedStateOf(paused.checkpoint);
  const calls = state?.llmLatestToolCalls;
  if (!Array.isArray(calls) || calls.length === 0) return history;
  const turn = assistantToolTurn(
    state as unknown as Parameters<typeof assistantToolTurn>[0],
    calls,
  );
  return turn === undefined ? history : [...history, turn];
}
