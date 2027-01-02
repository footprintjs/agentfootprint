import type { AgentfootprintEvent } from '../../events/registry.js';
import { CONSUMER_SCOPE_RUN_ID } from '../../bridge/eventMeta.js';

/** A pause request or reply from the caller has no execution identity.
 * It cannot vouch for the outcome or add another execution to that outcome. */
export function isPauseNotice(type: unknown, runId: unknown): boolean {
  return (
    runId === CONSUMER_SCOPE_RUN_ID &&
    (type === 'agentfootprint.pause.request' || type === 'agentfootprint.pause.resume')
  );
}

/** Existing Agent envelopes keep their original handling of caller notifications. */
export function eventsForRunId(
  events: readonly AgentfootprintEvent[],
): readonly AgentfootprintEvent[] {
  return events.some((e) => e.type === 'agentfootprint.runner.outcome')
    ? events.filter((e) => !isPauseNotice(e.type, e.meta.runId))
    : events;
}
