/**
 * core/checkpointHistory — a stored conversation's `history`, admitted message
 * by message at the checkpoint door (`runCheckpoint.ts` · `validateCheckpoint`).
 *
 * The conversation itself, message by message (8.18.0). `Array.isArray` was
 * the whole check, one field away from `originalInput.message` — which HAS
 * been string-checked since the door was written. A checkpoint that
 * round-tripped through a store, a hand edit, or an older writer could carry
 * a turn with no `content`, deserialize cleanly, and take the run down on
 * its first composition with a TypeError naming neither the checkpoint nor
 * the turn. A persisted artifact is checked at the door it comes in.
 *
 * @example
 * ```ts
 * admitStoredHistory([{ role: 'user', content: 'hi' }]); // passes
 * admitStoredHistory([{ role: 'user' }]); // TypeError naming history[0]
 * ```
 */

import { assertStoredReplyOrigin } from './replyOrigin.js';
import { assertStoredTypedAnswerMark } from '../tools/typedAnswer.js';
import type { LLMMessage } from '../provider-contract/types.js';
import { applyReplayRetirements } from '../thinking/replayHistory.js';
import type { RunCheckpointTracker } from './runCheckpoint.js';
import type { FlowchartCheckpoint } from 'footprintjs';
import { withCheckpointData } from '../redaction/privateCaller.js';
import { markLegacySkillListings } from '../security/skillListingHistory.js';
import { AGENT_CHECKPOINT_VERSION } from './runCheckpointTypes.js';
import { withoutPriorInitialArgumentChecks } from './initialArgumentCheckpoint.js';

/** Read only approved replay edits onto the history each checkpoint already owns. */
export function checkpointReplayHistory(
  history: readonly LLMMessage[],
  tracker?: RunCheckpointTracker,
): readonly LLMMessage[] {
  return applyReplayRetirements(history, tracker?.replayRetirements ?? []);
}

/** The Agent's catalog provenance floor is separate from the engine checkpoint version. */
export function stampAgentPause(checkpoint: FlowchartCheckpoint): FlowchartCheckpoint {
  return withCheckpointData(withoutPriorInitialArgumentChecks(checkpoint), {
    agentCheckpointVersion: AGENT_CHECKPOINT_VERSION,
  });
}

/** Old Agent pauses have the same provenance limits as old conversation checkpoints. */
export function admitPauseCatalogHistory(checkpoint: FlowchartCheckpoint): FlowchartCheckpoint {
  if (
    Object.getOwnPropertyDescriptor(checkpoint, 'agentCheckpointVersion')?.value ===
    AGENT_CHECKPOINT_VERSION
  )
    return checkpoint;
  const state = checkpoint.sharedState;
  if (!Array.isArray(state?.history)) return checkpoint;
  const history = markLegacySkillListings(state.history as readonly LLMMessage[]);
  return history === state.history
    ? checkpoint
    : withCheckpointData(checkpoint, { sharedState: withCheckpointData(state, { history }) });
}

/** Admit stored conversation messages and any marks on their retained folded originals. */
export function admitStoredHistory(history: readonly unknown[], folded: unknown): void {
  for (const [i, msg] of history.entries()) {
    if (!msg || typeof msg !== 'object') {
      throw new TypeError(
        `[resumeOnError] checkpoint history[${i}] is not a message (got ${
          msg === null ? 'null' : typeof msg
        }). Each entry must be { role, content }.`,
      );
    }
    assertStoredReplyOrigin(msg, `history[${i}]`);
    const m = msg as { role?: unknown; content?: unknown };
    if (typeof m.role !== 'string' || typeof m.content !== 'string') {
      throw new TypeError(
        `[resumeOnError] checkpoint history[${i}] is missing text: \`role\` is ${typeof m.role}, ` +
          `\`content\` is ${
            m.content === undefined ? 'missing' : typeof m.content
          }. Every turn in a stored conversation must carry { role: string, content: string } — ` +
          `a turn without content cannot be composed into the next request, and the failure ` +
          `would otherwise surface deep inside the run rather than here.`,
      );
    }
    assertStoredTypedAnswerMark(m, `history[${i}]`);
  }
  admitFoldedMarks(folded, 'folded');
}

/** Native resume owns the rest of the pause checkpoint's history validation. */
export function admitPauseTypedAnswers(state: Record<string, unknown>): void {
  admitMarks(state.history, 'sharedState.history');
  admitFoldedMarks(state.foldedSpans, 'sharedState.foldedSpans');
}

function admitMarks(messages: unknown, location: string): void {
  if (!Array.isArray(messages)) return;
  for (const [index, message] of messages.entries()) {
    assertStoredReplyOrigin(message, `${location}[${index}]`);
    assertStoredTypedAnswerMark(message, `${location}[${index}]`);
  }
}

function admitFoldedMarks(spans: unknown, location: string): void {
  if (!Array.isArray(spans)) return;
  for (const [index, span] of spans.entries()) {
    admitMarks(span?.messages, `${location}[${index}].messages`);
  }
}
