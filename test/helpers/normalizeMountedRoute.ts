import type { AgentfootprintEvent } from '../../src/events/registry.js';

/** These probes use native, numeric run namespaces. Check the complete child
 * address before aliasing its one volatile segment. Leave other events alone. */
export function normalizeMountedRoute(alias: (runId: string) => string) {
  const starts = new Map<string, string>();
  return (event: AgentfootprintEvent): AgentfootprintEvent => {
    const { runId, runtimeStageId, subflowPath } = event.meta;
    const key = JSON.stringify([runId, subflowPath]);
    if (event.type === 'agentfootprint.agent.turn_start' && subflowPath.length)
      starts.set(key, runtimeStageId);
    // Terminal stages may add a final path component to the opening.
    if (event.type === 'agentfootprint.agent.turn_end') {
      for (let size = subflowPath.length; size > 0; size--) {
        if (starts.delete(JSON.stringify([runId, subflowPath.slice(0, size)]))) break;
      }
    }
    if (event.type !== 'agentfootprint.agent.route_decided') return event;

    const opening = starts.get(key);
    if (opening === undefined) {
      if (Object.hasOwn(event.payload, 'subagentRunId'))
        throw new Error('A route without an active child supplied a child identifier');
      return event;
    }
    const suffix = '/agent/0/' + opening;
    if (event.payload.subagentRunId !== runId + suffix)
      throw new Error('The route must name the exact opening in the same run and subflow');
    return { ...event, payload: { ...event.payload, subagentRunId: alias(runId) + suffix } };
  };
}
