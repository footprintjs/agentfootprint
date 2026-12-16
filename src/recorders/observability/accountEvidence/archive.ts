/** Read an authorized archive in memory only. Never enroll, file or mint a
 * companion from a recording that lacks a producer-issued capture. */
import { copyJson, jsonBytes, ownData } from '../../../lib/boundedJson.js';
import { readCallOccurrenceKey } from '../../../lib/callOccurrence.js';
import { toWireJson } from '../../../lib/wireJson.js';
import type { Recording } from '../recordRun.js';
import { EvidenceBook } from './book.js';
import { MAX_BYTES, MAX_EVENTS, type Fields } from './fields.js';
import { AccountEvidenceTooLarge, restoreAccountInput, type AccountInput } from './read.js';

function requireFact(ok: boolean): asserts ok {
  if (!ok) throw new Error('Unsupported archive.');
}

/** On a resumed leg, require the exact retained history prefix, the pending
 * proposal, its first committed reply and its matching native end event.
 * Reused provider IDs alone cannot establish this relationship. */
function priorLeg(initial: Fields, current: Fields) {
  const { history, pausedToolCallId, turnRoute, entryScores, entryScorer } = initial;
  if (history === undefined) return;
  requireFact(Array.isArray(history) && history.length > 0 && typeof pausedToolCallId === 'string');
  const retained = copyJson(
    {
      history,
      ...(turnRoute !== undefined && { turnRoute }),
      ...(entryScores !== undefined && { entryScores }),
      ...(entryScorer !== undefined && { entryScorer }),
    },
    MAX_BYTES,
    true,
    56,
  ) as Fields;
  const after = current.history;
  requireFact(
    Array.isArray(after) &&
      after.length > history.length &&
      toWireJson(after.slice(0, history.length)) === toWireJson(retained.history),
  );
  const answer = ownData(after[history.length]);
  const key = readCallOccurrenceKey(answer);
  requireFact(
    typeof key === 'string' && answer.role === 'tool' && answer.toolCallId === pausedToolCallId,
  );
  const proposal = ownData(after[history.length - 1]);
  requireFact(proposal.role === 'assistant' && Array.isArray(proposal.toolCalls));
  const matches = proposal.toolCalls
    .map((row) => ownData(row))
    .filter((row) => readCallOccurrenceKey(row) === key);
  requireFact(
    matches.length === 1 &&
      matches[0].id === pausedToolCallId &&
      matches[0].name === answer.toolName,
  );
  return { initialState: retained, key, toolCallId: pausedToolCallId };
}

export function archivedAccount(
  base: Recording,
  runId: string,
  owner: string,
  limit: number,
): AccountInput | undefined {
  try {
    requireFact(base.events.length <= MAX_EVENTS);
    const book = new EvidenceBook();
    for (const event of base.events) book.accept(event);
    const facts = book.finish(base.snapshot, 'held-history');
    requireFact(facts.runId === runId && facts.ownerRunId === owner);
    const initial = ownData(ownData(base.snapshot).initialState);
    const resumed = priorLeg(initial, facts.sharedState);
    if (resumed && jsonBytes(resumed.initialState) + jsonBytes(facts) > MAX_BYTES) return;
    return restoreAccountInput(facts, limit, resumed);
  } catch (error) {
    if (error instanceof AccountEvidenceTooLarge) throw error;
    return undefined;
  }
}
