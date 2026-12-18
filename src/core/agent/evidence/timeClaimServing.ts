import { readCallOccurrenceKey } from '../../../lib/callOccurrence.js';
import type { AgentState } from '../types.js';

/** The answering request retained these exact tool occurrences in full.
 * The grouped mapper transfers only indexes, as one replaceable array.
 * Omitted/ambiguous positions and unknown projections cannot cross. */
export function servedTimePositions(
  state: Pick<AgentState, 'sourceLinkConsumer' | 'sourceLinkServedRows' | 'history'>,
): readonly number[] {
  const consumer = state.sourceLinkConsumer;
  if (!consumer || consumer.historyProtected) return [];
  const matching = state.sourceLinkServedRows?.filter((row) => row.consumer === consumer.consumer);
  if (matching?.length !== 1) return [];
  const field = matching[0].served.find((entry) => entry.key === 'history');
  if (!field) return [];
  const positions: number[] = [];
  for (const { occurrence, element } of consumer.historyPositions) {
    const message = state.history?.[element];
    if (
      message?.role === 'tool' &&
      readCallOccurrenceKey(message) === occurrence &&
      (!field.elements || field.elements.some(([start, end]) => start <= element && element < end))
    )
      positions.push(element);
  }
  return positions;
}
