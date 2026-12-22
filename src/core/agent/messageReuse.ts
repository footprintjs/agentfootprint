/**
 * messageReuse — a message that says what it said in the previous request IS the
 * object the previous request used.
 *
 * Role:  Memo. The call stage passes the history it read through it, once per
 *        model call; it reads no scope and emits nothing.
 *
 * Why it exists: three memos are keyed by a message OBJECT, so that a run works
 * out each message once instead of once per call — the wire projection
 * (`composeRequest.ts`), the receipt's digests (`receipt/receiptDigests.ts`) and
 * the context check's hashes (`contextBinding/composition.ts`). footprintjs 16
 * gives every step its own copy of what it reads from state, so the same history
 * arrives as new objects on every call; without this step all three would miss
 * and a run would hash its whole conversation again on every call.
 *
 * The pattern is structural sharing, as state libraries do it: compare by
 * content, keep the earlier reference. What a call sends does not change.
 *
 * Lifetime: it holds the messages of ONE request, the newest one. One per run,
 * or one per chart where no run value exists.
 */

import { deepEqual } from 'foottrace';
import type { LLMMessage } from '../../provider-contract/types.js';

/** See {@link createMessageReuse}. */
export interface MessageReuse {
  /** `messages`, each one replaced by the previous request's equal object. */
  reuse(messages: readonly LLMMessage[]): readonly LLMMessage[];
}

/**
 * Start with no earlier request.
 *
 * A history keeps its order: it grows at the end, a window drops from its front,
 * a fold puts one summary in place of many. So one walk forward over the
 * previous request finds every message that stayed, and each earlier object is
 * given out at most once.
 */
export function createMessageReuse(): MessageReuse {
  let previous: readonly LLMMessage[] = [];
  return {
    reuse(messages) {
      let next = 0;
      const reused = Array.from(messages, (message) => {
        for (let at = next; at < previous.length; at++) {
          const before = previous[at];
          if (before === undefined || !sameMessage(before, message)) continue;
          next = at + 1;
          return before;
        }
        return message;
      });
      previous = reused;
      return reused;
    },
  };
}

/** Equal by content. The two text fields go first: a walk past other messages stays cheap. */
function sameMessage(before: LLMMessage, message: LLMMessage): boolean {
  return (
    before.role === message.role && before.content === message.content && deepEqual(before, message)
  );
}
