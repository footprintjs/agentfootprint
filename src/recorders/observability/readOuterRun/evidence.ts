import { CONSUMER_SCOPE_RUN_ID } from '../../../bridge/eventMeta.js';
import { ownData, readOwnList } from '../../../lib/boundedJson.js';
import { SUBFLOW_IDS } from '../../../lib/conventions.js';
import { servedUnderPolicy } from '../../../redaction/marker.js';
import { RUN_CONFIGURED_EVENT } from '../recordedManifest.js';
import { isPauseNotice } from '../pauseNotice.js';
import { RECORDING_ENVELOPE_FORMAT } from '../recordingEnvelope.js';

export interface OuterEvidence {
  readonly complete: boolean;
  readonly underPolicy: boolean;
  readonly structure: unknown;
  readonly version?: string;
  readonly outcome?: unknown;
  readonly agent?: {
    readonly owner: string;
    readonly configuration: unknown;
    readonly start: unknown;
    readonly end: unknown;
  };
}

export function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Match the run and the owning component before reading any content. */
export function outerEvidence(source: unknown): OuterEvidence | undefined {
  const top = ownData(source);
  const envelope = 'format' in top || 'recording' in top;
  if (envelope && top.format !== RECORDING_ENVELOPE_FORMAT) return undefined;
  const saved = envelope ? ownData(top.recording) : top;
  const facts = envelope ? ownData(top.run) : undefined;
  const version = envelope ? ownData(top.producer).agentfootprintVersion : undefined;
  const events = readOwnList(saved.events, 100_000);
  if (!events || events.unread || !events.entries.length) return undefined;
  let runId = facts?.runId;
  if (facts && !text(runId)) return undefined;
  const common = {
    complete:
      !facts ||
      (facts.complete === true &&
        facts.droppedEvents === 0 &&
        (facts.firstRetainedEventIndex === undefined || facts.firstRetainedEventIndex === 0)),
    underPolicy: servedUnderPolicy(saved.snapshot),
    structure: saved.structure,
    ...(text(version) && version !== 'unknown' && { version }),
  };

  let owner: string | undefined;
  let configuration: unknown;
  let start: unknown;
  let end: unknown;
  let outcome: unknown;
  for (const [index, raw] of events.entries.entries()) {
    const { type, meta, payload } = ownData(raw);
    const address = ownData(meta);
    if (isPauseNotice(type, address.runId)) continue;
    runId ??= address.runId;
    if (!text(runId) || runId === CONSUMER_SCOPE_RUN_ID || address.runId !== runId)
      return undefined;
    if (
      type !== 'agentfootprint.runner.outcome' &&
      type !== RUN_CONFIGURED_EVENT &&
      type !== 'agentfootprint.agent.turn_start' &&
      type !== 'agentfootprint.agent.turn_end'
    )
      continue;
    const path = readOwnList(address.compositionPath, 1);
    const mounts = readOwnList(address.subflowPath, 1);
    if (!path || !mounts) return undefined;
    const component = path.entries[0];
    const root =
      !path.unread && text(component) && !mounts.entries.length && address.mountedTurn !== true;
    if (type === 'agentfootprint.runner.outcome') {
      // A malformed or duplicate outcome cannot turn into a legacy Agent.
      if (!root || outcome !== undefined || payload == null) return undefined;
      outcome = payload;
    } else if (type === RUN_CONFIGURED_EVENT && root) {
      if (index !== 0) return undefined;
      owner = component;
      configuration = payload;
    } else if (owner && component === owner && !path.unread && address.mountedTurn !== true) {
      if (type === 'agentfootprint.agent.turn_start' && root) {
        if (start !== undefined || end !== undefined || payload == null) return undefined;
        start = payload;
      }
      // Older Agents emitted turn_end inside their direct Final subflow
      // before the explicit rootTurn marker was added.
      if (
        type === 'agentfootprint.agent.turn_end' &&
        (address.rootTurn === true ||
          (address.rootTurn === undefined &&
            !mounts.unread &&
            mounts.entries[0] === SUBFLOW_IDS.FINAL))
      ) {
        if (end !== undefined || start === undefined || payload == null) return undefined;
        end = payload;
      }
    }
  }
  if (outcome !== undefined) return owner ? undefined : { ...common, outcome };
  if (!common.complete || !owner || start === undefined || end === undefined) return undefined;
  return { ...common, agent: { owner, configuration, start, end } };
}
