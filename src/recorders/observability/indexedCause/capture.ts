import type { RecordScope } from 'foottrace/cause';
import type { ArtifactScope } from '../../../artifacts/types.js';
import { copyJson, ownData, readOwnList } from '../../../lib/boundedJson.js';
import { REDACTION_MARKER_ID } from '../../../redaction/marker.js';
import { scopeKey } from './ticket.js';

export const MAX_COMMITS = 4096;
const MAX_FIELDS = 200_000;
const MAX_BYTES = 8 * 1024 * 1024;

function requireFact(ok: boolean): asserts ok {
  if (!ok) throw Error('Incomplete recorded evidence.');
}

function list(raw: unknown, max: number) {
  const found = readOwnList(raw, max);
  requireFact(found !== undefined && found.unread === 0);
  return found.entries;
}

/** Names and read prefixes on the native root log only. No operands, stage
 * values, source locations or child logs. Foottrace checks commit grammar. */
function commitNames(log: unknown): readonly unknown[] {
  let available = MAX_FIELDS;
  const all = list(log, MAX_COMMITS);
  requireFact(all.length > 0);
  const headers = all.map((entry) => {
    const {
      runtimeStageId,
      stageId,
      phase,
      idx,
      beganAt,
      sawUntil,
      viewAt,
      untrackedSources,
      redactedPaths,
      trace,
    } = ownData(entry);
    requireFact(list(redactedPaths, 0).length === 0);
    const writes = list(trace, available);
    available -= writes.length;
    const paths = writes.map((item) => {
      const { path, verb, builtOnView, readKeys } = ownData(item);
      const keys = list(readKeys, Math.min(128, available));
      available -= keys.length;
      return { path, verb, ...(builtOnView !== undefined && { builtOnView }), readKeys: keys };
    });
    return {
      runtimeStageId,
      stageId,
      idx,
      ...(phase !== undefined && { phase }),
      ...(beganAt !== undefined && { beganAt }),
      ...(sawUntil !== undefined && { sawUntil }),
      ...(viewAt !== undefined && { viewAt }),
      ...(untrackedSources !== undefined && { untrackedSources }),
      redactedPaths: [],
      trace: paths,
    };
  });
  return copyJson(headers, MAX_BYTES, true, 10) as readonly unknown[];
}

/** Require the native completed leg, its exact owner and its current scope.
 * Policy-marked histories and exact source inventories require their own
 * policy-aware readers. Never downgrade them to a prefix-based explanation. */
export function capturedRoot(recording: unknown, owner: string, scope: ArtifactScope): RecordScope {
  const { snapshot, events } = ownData(recording);
  const {
    recorders,
    runId,
    logAddress,
    writeProvenance,
    readSources,
    capture,
    initialState,
    sharedState,
    commitLog,
  } = ownData(snapshot);
  requireFact(typeof runId === 'string' && runId.length > 0 && runId.length <= 128);
  const address = ownData(logAddress);
  requireFact(address.logRunId === runId && list(address.drillPath, 0).length === 0);
  requireFact(
    writeProvenance === 'reads-prefix' && readSources === undefined && capture === undefined,
  );
  requireFact(ownData(initialState).history === undefined);
  requireFact(scopeKey(ownData(sharedState).runIdentity as ArtifactScope) === scopeKey(scope));
  for (const item of list(recorders, 1024)) {
    const { id } = ownData(item);
    requireFact(typeof id === 'string' && id !== REDACTION_MARKER_ID);
  }
  let started = false,
    ended = false;
  const timeline = list(events, 100_000);
  for (const [i, event] of timeline.entries()) {
    const { type, meta } = ownData(event);
    const { runId: eventRun, sourcePosition, rootTurn } = ownData(meta);
    requireFact(typeof type === 'string' && eventRun === owner);
    requireFact((i === 0) === (type === 'agentfootprint.agent.run_configured'));
    if (type === 'agentfootprint.agent.turn_start') {
      requireFact(!started);
      started = true;
    }
    if (type === 'agentfootprint.agent.turn_end') {
      requireFact(
        started && !ended && rootTurn === true && ownData(sourcePosition).engineRunId === runId,
      );
      ended = true;
    }
  }
  requireFact(ended);
  return Object.freeze({
    address: Object.freeze({ logRunId: runId, drillPath: Object.freeze([]) }),
    commitLog: commitNames(commitLog),
  });
}
