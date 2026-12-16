/**
 * Inputs to answer-account/view, facts and showLeaves, and assessment/chart.
 * Keep original indices in every list. In particular, a result or history row
 * may be judged against a different rowsAt declaration when it is reopened.
 * No app declarations, presentation, or assessment are cached here.
 */
import { copyJson, ownData } from '../../../lib/boundedJson.js';
import { readCallOccurrenceKey } from '../../../lib/callOccurrence.js';
import { REDACTION_MARKER_ID } from '../../../redaction/marker.js';

export type Fields = Readonly<Record<string, unknown>>;
export type AccountEventFact = readonly [string, Fields];

export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_EXPANDED_BYTES = 8 * 1024 * 1024;
export const MAX_EVENTS = 32_768;

/** Evidence filed before a key was added here cannot be told apart from
 * evidence that has it. Adding a key therefore raises EVIDENCE_VERSION. */
export const EVIDENCE_VERSION = 2;

/** Every committed state key the answer account or the standing fold reads.
 * test/answer-account/incremental-state-keys.test.ts removes each OTHER key
 * from a real recording and requires the same account. */
export const ACCOUNT_STATE_KEYS = [
  'userMessage',
  'turnNumber',
  // assessment/results/retrieval · retrievalReasons counts this turn's requests against it.
  'iteration',
  'history',
  'pausedToolCallId',
  'turnRoute',
  'entryScores',
  'entryScorer',
  'findingsLedger',
  'coverageDeclared',
  'enteredToolCalls',
  'enteredToolCallsComplete',
  'settledToolCalls',
  'settledToolCallsComplete',
  'middlewareDecisions',
  'placedTickets',
  'argumentAsk',
  'libraryResultLimits',
  'libraryResultLimitsIncomplete',
  'unsupportedValues',
  'answerValidation',
  'answerCitations',
  'answerExecutionClaims',
  'sourceConsultation',
  'stoppedEarly',
  'llmLatestStopReason',
] as const;
const stateKeys = ACCOUNT_STATE_KEYS;

function select(source: Fields, keys: readonly string[]): Fields {
  const result: Record<string, unknown> = {};
  for (const key of keys) if (source[key] !== undefined) result[key] = source[key];
  return result;
}

/** The run owner, session scope and stage are the only envelope fields readers use. */
export function eventFields(value: unknown): { stage: Fields; fact: AccountEventFact } {
  const { type, meta, payload } = ownData(value);
  if (typeof type !== 'string' || !type.startsWith('agentfootprint.') || type.length > 512)
    throw new Error('Unrecognized event.');
  const stage = select(ownData(meta), ['runId', 'sessionId', 'runtimeStageId']);
  const fields = ownData(payload);
  const fact: AccountEventFact = [type, payloadOf(type.slice('agentfootprint.'.length), fields)];
  return { stage, fact };
}

const declaredFacts = new Set([
  'agent.evidence_checked',
  'skill.turn_routed',
  'skill.rejected',
  'skill.graph_declared',
  'tools.absent',
  'tools.coverage_declared',
  'tools.semantics_declared',
  'findings.declared',
  'artifacts.presented',
  'checkin.request',
  'checkin.decision',
  'middleware.decision',
  'validation.args_invalid',
  'permission.check',
  'pause.resume',
]);

function payloadOf(kind: string, fields: Fields): Fields {
  switch (kind) {
    case 'agent.run_configured':
      return select(fields, ['llm', 'skillGraph', 'evidenceGate', 'window']);
    case 'agent.turn_start':
      return select(fields, ['userPrompt']);
    case 'agent.turn_end':
      // Standing, limits and their attribution are read again when the
      // answer is split into model and framework prose. Keep the whole
      // terminal verdict together, including omission flags.
      return fields;
    case 'context.injected':
      return select(fields, [
        'slot',
        'source',
        'sourceId',
        'asRole',
        'position',
        'contentHash',
        'callOccurrenceKey',
      ]);
    case 'context.slot_composed':
      return select(fields, ['slot', 'iteration', 'sourceBreakdown']);
    case 'stream.llm_start':
      return select(fields, ['iteration']);
    case 'stream.tool_start':
    case 'stream.tool_end':
      // recordedCalls/events reads iteration_end.history only to reconstruct a
      // legacy address. Never abbreviate a run which needs that fallback.
      if (
        typeof readCallOccurrenceKey(fields) !== 'string' ||
        typeof fields.toolCallId !== 'string'
      )
        throw new Error('Tool occurrence cannot be identified.');
      return kind === 'stream.tool_start'
        ? select(fields, ['toolCallId', 'toolName', 'callOccurrenceKey'])
        : fields;
    default:
      return declaredFacts.has(kind) ? fields : {};
  }
}

export interface AccountFieldSnapshot {
  readonly runId: string;
  readonly sharedState: Fields;
}

/** Policy markers and log-dependent omissions require the full reader. Only the archive reader verifies held history separately. */
export function snapshotFields(value: unknown, archive?: 'held-history'): AccountFieldSnapshot {
  const snapshot = ownData(value);
  const { runId, recorders } = snapshot;
  if (
    typeof runId !== 'string' ||
    !runId ||
    runId.length > 1024 ||
    !Array.isArray(recorders) ||
    recorders.length > 1024
  )
    throw new Error('Incomplete snapshot.');
  for (let i = 0; i < recorders.length; i++) {
    const item = ownData(Object.getOwnPropertyDescriptor(recorders, i)?.value);
    if (typeof item.id !== 'string' || item.id === REDACTION_MARKER_ID)
      throw new Error('Requires policy-aware replay.');
  }
  if (!archive && ownData(snapshot.initialState).history !== undefined)
    throw new Error('Resumed call needs prior history.');
  const selected = select(ownData(snapshot.sharedState), stateKeys);
  const sharedState = copyJson(selected, MAX_BYTES, true, 56) as Fields;
  checkState(sharedState);
  return Object.freeze({ runId, sharedState });
}

export function checkState(state: Fields): void {
  ownData(state, stateKeys);
  if (!Array.isArray(state.history) || typeof state.turnNumber !== 'number')
    throw new Error('Missing committed history.');
  if (state.sourceConsultation !== undefined) {
    const { omissions } = ownData(state.sourceConsultation);
    if (omissions !== undefined && (!Array.isArray(omissions) || omissions.length > 0))
      throw new Error('Omission needs commit evidence.');
  }
}
