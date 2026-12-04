import { readCallOccurrenceKey } from '../lib/callOccurrence.js';
import type { InnerCallRan } from '../provider-contract/innerCalls.js';
import { innerOrdinal, innerOwnerKey } from '../lib/innerOccurrence.js';
import type { LLMMessage } from '../provider-contract/types.js';
import { InnerCallPolicyUnavailableError } from '../redaction/innerCallPolicyCarrier.js';

/** An independently retained receipt is required even when every inner row is withheld. */
export function checkedInnerCalls(
  proposal: object,
  result: LLMMessage,
  forPolicy: boolean,
): readonly InnerCallRan[] {
  const receiptField = Object.getOwnPropertyDescriptor(result, 'innerOccurrenceReceipt');
  const calls = result.calls;
  if (receiptField === undefined && !calls?.some((row) => 'innerOccurrence' in row))
    return calls ?? [];

  const receipt = receiptField?.value;
  const owner = innerOwnerKey(receipt);
  const key = readCallOccurrenceKey(proposal);
  if (
    owner !== undefined &&
    typeof key === 'string' &&
    readCallOccurrenceKey(receipt) === key &&
    readCallOccurrenceKey(result) === key &&
    Array.isArray(calls) &&
    Object.getOwnPropertyDescriptor(receipt, 'entered')?.value === calls.length
  ) {
    let ordinal = 0;
    for (const [, row] of calls.entries()) {
      const next = innerOrdinal(row?.innerOccurrence);
      if (next === undefined || next <= ordinal || innerOwnerKey(row?.innerOccurrence) !== owner)
        return unavailable(forPolicy);
      ordinal = next;
    }
    return calls;
  }
  return unavailable(forPolicy);
}

/** A second proposal with the same native address makes that address ambiguous, even if one reply was consumed. */
export function ambiguousProposalKeys(history: readonly LLMMessage[]): Set<string> {
  const seen = new Set<string>();
  const ambiguous = new Set<string>();
  for (const message of history) {
    if (message.role !== 'assistant') continue;
    for (const proposal of message.toolCalls ?? []) {
      const key = readCallOccurrenceKey(proposal);
      if (typeof key !== 'string') continue;
      if (seen.has(key)) ambiguous.add(key);
      seen.add(key);
    }
  }
  return ambiguous;
}

function unavailable(forPolicy: boolean): readonly InnerCallRan[] {
  if (forPolicy) throw new InnerCallPolicyUnavailableError();
  return [];
}
