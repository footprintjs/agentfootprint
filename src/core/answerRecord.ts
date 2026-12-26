/**
 * answerRecord — the record of a pause that asks for no approval, so that it is used once.
 *
 * A missing detail runs the call it waits for as soon as it is answered, and a sign-in as soon as it is done. Nobody
 * approves anything, so no consent request names them. Their pause carries this record instead, and the resume that
 * uses the pause spends its id in the agent's decision ledger. When that happens is the rule of
 * `toolCalls/resume/answerOnce.ts`.
 */
import type { FlowchartCheckpoint } from 'footprintjs';
import { pausedStateOf } from './consentPauseState.js';
import { randomHex, recordedRequestId, type PendingRequest } from './consentRequest.js';

/**
 * A new record. Its id is random and bound to nothing: it is not put to the person, and no answer quotes it.
 *
 * It names no ledger: such a pause is never closed as "did not run" (`consentRequest.ts` · `proveNeverRan`), and an
 * agent with another ledger cannot tell that it is another one. The nonce is there because the reader of a record
 * asks for one.
 */
export function mintAnswerRecord(): PendingRequest {
  return { id: randomHex(32), nonce: randomHex(16) };
}

/**
 * Whether a checkpoint's paused stage records a request nobody can read any more: something changed the stored
 * pause, for example a scrubber that replaced the nonce. A pause that recorded none is an older one, and no
 * damage. Never a throw.
 */
export function hasUnreadableRequest(checkpoint: FlowchartCheckpoint): boolean {
  try {
    const recorded = pausedStateOf(checkpoint)?.pausedRequest;
    return recorded !== undefined && recordedRequestId(recorded) === undefined;
  } catch {
    return false;
  }
}
