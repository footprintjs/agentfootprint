import type { TimeClaimDecision, TimeClaimRange } from './claim.js';
import { toUtc } from './instant.js';
import { covers, sameRange } from './range.js';

export { isTimeClaimId } from './claim.js';

export function isTimeClaimCallId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 256 &&
    value.trim().length > 0 &&
    !/\p{Cc}/u.test(value)
  );
}

function instant(value: string): string {
  const utc = toUtc(value, 'strict');
  return utc === undefined
    ? value
    : utc.replace('T', ' ').replace(/:00Z$/, 'Z').replace('Z', ' UTC');
}

const span = (range: TimeClaimRange) => `${instant(range.from)} to ${instant(range.to)}`;

/** Compose only from admitted instants. A narrow query says nothing about retention elsewhere. */
export function timeClaimLine(decision: TimeClaimDecision): string | undefined {
  const { asked, read, held, claimed, samples, status } = decision;
  if (!asked || !read) return;
  const over = status === 'overclaim';
  const parts = [`You asked for ${span(asked)}.`, `The tool read ${span(read)}.`];
  if (!held) parts.push('The source did not establish its retention period.');
  else if (!covers(held, read) || !covers(held, asked)) {
    parts.push(`The source reported data held from ${span(held)}.`);
  }
  if (samples && (!covers(samples, asked) || !covers(samples, read))) {
    parts.push(`The reported sample coverage runs from ${span(samples)}.`);
  } else if (decision.reason === 'samples-unavailable') {
    parts.push('Sample coverage is unknown.');
  }
  if (
    !over &&
    parts.length === 2 &&
    sameRange(asked, read) &&
    (!claimed || sameRange(asked, claimed))
  )
    return;
  if (over) parts.push('The answer claims more time than this evidence supports.');
  parts.push('End times are exclusive.');
  return parts.join(' ');
}

/** Only reuse a projection on its original native occurrence. */
export function sameTimeClaimOccurrence(
  previous: TimeClaimDecision,
  current: Pick<TimeClaimDecision, 'id' | 'toolCallId' | 'callOccurrenceKey'>,
): boolean {
  const key = current.callOccurrenceKey;
  return (
    !!key &&
    previous.id === current.id &&
    previous.toolCallId === current.toolCallId &&
    key.every((word, i) => word === previous.callOccurrenceKey?.[i])
  );
}

function sameEvidence(previous: TimeClaimDecision, current: TimeClaimDecision): boolean {
  return (['asked', 'read', 'held', 'samples'] as const).every((field) => {
    const a = previous[field];
    const b = current[field];
    return a && b ? sameRange(a, b) : a === b;
  });
}

/** Both occurrences have already passed the native address reader. A changed
 * source or an unrecognized answer cannot earn credit for a repair. */
export function timeClaimRepair(
  previous: TimeClaimDecision,
  current: TimeClaimDecision,
): TimeClaimDecision['repair'] {
  if (previous.status !== 'overclaim') return;
  if (!sameTimeClaimOccurrence(previous, current)) return 'unconfirmed';
  if (current.status === 'supported') {
    return previous.claimed &&
      current.claimed &&
      !sameRange(previous.claimed, current.claimed) &&
      sameEvidence(previous, current)
      ? 'repaired'
      : 'unconfirmed';
  }
  if (current.status === 'overclaim') return 'unresolved';
  return current.reason === 'claim-absent' ? 'removed' : 'unconfirmed';
}
