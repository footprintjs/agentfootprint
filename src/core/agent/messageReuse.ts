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
 * the context check's hashes (`contextBinding/composition.ts`). They hit only
 * while a message that did not change arrives as the SAME object. footprintjs
 * hands it over that way today and does not promise to: were a step given its own
 * copy of the history, all three would miss and a run would hash its whole
 * conversation again on every call.
 *
 * The pattern is structural sharing, as state libraries do it: compare by
 * content, keep the earlier reference. What a call sends does not change.
 *
 * Lifetime: it holds the messages of ONE request, the newest one, and there is
 * one per run (`runValues.ts`). Never share one between runs: a provider or a
 * host that edits a message would then edit another run's.
 */

import { deepEqual } from 'foottrace';
import type { LLMMessage } from '../../provider-contract/types.js';

/** See {@link createMessageReuse}. */
export interface MessageReuse {
  /** `messages`, each one replaced by the previous request's equal object. */
  reuse(messages: readonly LLMMessage[]): readonly LLMMessage[];
}

/**
 * How often one call may look at the previous request, as a multiple of its
 * length. A history that only grew, or lost turns from its front, needs one;
 * every message put in before the ones that stayed needs one more.
 */
const LOOKS = 4;

/**
 * Start with no earlier request.
 *
 * A history keeps its order: it grows at the end, a window drops from its front,
 * a fold puts one summary in place of many. So one walk forward over the
 * previous request finds every message that stayed, and each earlier object is
 * given out at most once.
 *
 * A host's window may rewrite every message. Then nothing is found, and each
 * message would be compared with all of them. So the walk gives up after
 * {@link LOOKS} times the length: a message not found only costs one hash more.
 */
export function createMessageReuse(): MessageReuse {
  let previous: readonly LLMMessage[] = [];
  return {
    reuse(messages) {
      let next = 0;
      let looks = LOOKS * previous.length;
      const reused = Array.from(messages, (message) => {
        for (let at = next; at < previous.length && looks > 0; at++) {
          looks -= 1;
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

/**
 * Equal by content. The two text fields go first, because they tell most messages
 * apart. Not told apart: the order of keys, and a key that holds `undefined` from
 * no key at all. The receipt's hashes do not tell those apart either.
 */
function sameMessage(before: LLMMessage, message: LLMMessage): boolean {
  return (
    before.role === message.role && before.content === message.content && deepEqual(before, message)
  );
}
