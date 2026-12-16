import { toWireJson } from '../../../lib/wireJson.js';
import { copyJson, jsonBytes, ownData } from '../../../lib/boundedJson.js';
import { digestOf, type AccountEvidence } from './book.js';
import {
  checkState,
  eventFields,
  EVIDENCE_VERSION,
  MAX_BYTES,
  MAX_EVENTS,
  MAX_EXPANDED_BYTES,
  type AccountEventFact,
  type Fields,
  type AccountFieldSnapshot,
} from './fields.js';

export class AccountEvidenceTooLarge extends Error {}

// JSON syntax around a meta object and a [type, payload] pair, excluding
// the pair's own brackets and comma. The array separator is charged below.
const EVENT_OVERHEAD =
  jsonBytes({ meta: {}, type: '', payload: {} }) - jsonBytes({}) - jsonBytes(['', {}]);

interface AccountEvent {
  readonly type: string;
  readonly payload: Fields;
  readonly meta: Fields;
}

/** Internal input to explainRecording. It is deliberately not a replayable recording. */
export interface AccountInput {
  readonly snapshot: AccountFieldSnapshot;
  readonly events: readonly AccountEvent[];
  readonly structure: undefined;
}

function required(ok: boolean): asserts ok {
  if (!ok) throw new Error('Invalid account evidence.');
}

/** A single complete leg with one configured run, one question, one answer.
 * Never infer completion from a non-empty history or the last message. */
export function checkEvents(
  data: AccountEvidence,
  visit?: (meta: Fields, fact: AccountEventFact) => void,
  limit = Infinity,
): void {
  const { groups, facts, count, runId, ownerRunId, sharedState } = data;
  required(Array.isArray(groups) && Array.isArray(facts));
  required(Number.isInteger(count) && count > 0 && count <= MAX_EVENTS);
  required(groups.length <= count && facts.length <= count);
  required(typeof ownerRunId === 'string' && ownerRunId.length > 0 && ownerRunId.length <= 4096);
  const factBytes = facts.map((fact) => {
    required(Array.isArray(fact) && fact.length === 2);
    const [type, payload] = fact;
    const projected = eventFields({ type, payload, meta: {} });
    required(toWireJson(projected.fact) === toWireJson(fact));
    return jsonBytes(fact);
  });
  let budget = MAX_EXPANDED_BYTES - jsonBytes({ runId, sharedState }) - 32;
  let available = limit - jsonBytes({ snapshot: { runId, sharedState }, events: [] });
  let started = false;
  let ended = false;
  let seen = 0;
  let factCount = 0;
  for (const group of groups) {
    required(Array.isArray(group) && group.length === 3);
    const [stage, session, indices] = group;
    required(typeof stage === 'string' && (session === null || typeof session === 'string'));
    required(Array.isArray(indices) && indices.length > 0 && indices.length <= count - seen);
    const meta = Object.freeze({
      runId: ownerRunId,
      ...(session !== null && { sessionId: session }),
      runtimeStageId: stage,
    });
    const metaBytes = jsonBytes(meta);
    for (const index of indices) {
      required(Number.isInteger(index) && index >= 0 && index <= factCount && index < facts.length);
      if (index === factCount) factCount++;
      available -= metaBytes + EVENT_OVERHEAD + factBytes[index] + (seen ? 1 : 0);
      if (available < 0) throw new AccountEvidenceTooLarge();
      budget -= metaBytes + 32 + factBytes[index];
      required(budget >= 0);
      const fact = facts[index];
      required((seen === 0) === (fact[0] === 'agentfootprint.agent.run_configured'));
      if (fact[0] === 'agentfootprint.agent.turn_start') {
        required(!started && typeof fact[1].userPrompt === 'string');
        started = true;
      }
      if (fact[0] === 'agentfootprint.agent.turn_end') {
        required(started && !ended && typeof fact[1].finalContent === 'string');
        ended = true;
      }
      visit?.(meta, fact);
      seen++;
    }
  }
  required(ended && seen === count && factCount === facts.length);
}

/** An earlier version lacks state the account reads now. It is not damaged,
 * only unusable as a shortcut: the caller reads the whole recording instead.
 * Nothing in it is trusted to say so beyond its own version number. */
function isEarlierVersion(value: unknown): boolean {
  const version: unknown = ownData(value).version;
  return (
    typeof version === 'number' &&
    Number.isSafeInteger(version) &&
    version >= 1 &&
    version < EVIDENCE_VERSION
  );
}

/** Read only after the caller's normal artifact checks. No path through
 * malformed or oversized data produces a partial, apparently complete fold. */
export function readAccountEvidence(
  value: unknown,
  expectedRunId?: string,
  expectedOrigin?: string,
  limit = Infinity,
): AccountInput | 'outdated' | undefined {
  try {
    if (isEarlierVersion(value)) return 'outdated';
    const data = copyJson(value, MAX_BYTES, true, 64) as AccountEvidence;
    ownData(data, [
      'version',
      'ownerRunId',
      'runId',
      'sharedState',
      'groups',
      'facts',
      'count',
      'digest',
    ]);
    const { digest, ...body } = data;
    const { version, runId, sharedState } = body;
    required(
      version === EVIDENCE_VERSION &&
        typeof runId === 'string' &&
        runId.length > 0 &&
        runId.length <= 1024,
    );
    required(expectedRunId === undefined || expectedRunId === runId);
    required(
      expectedOrigin === undefined ||
        expectedOrigin === runId ||
        expectedOrigin === data.ownerRunId,
    );
    required(typeof digest === 'string' && digestOf(body) === digest);
    checkState(sharedState);
    const events: AccountEvent[] = [];
    checkEvents(data, (meta, [type, payload]) => events.push({ meta, type, payload }), limit);
    return { snapshot: { runId, sharedState }, events, structure: undefined };
  } catch (error) {
    if (error instanceof AccountEvidenceTooLarge) throw error;
    return undefined;
  }
}
