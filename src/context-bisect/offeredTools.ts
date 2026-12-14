import type { CapturedEventLike } from '../recorders/observability/recordedManifest.js';

export type OfferedToolCandidates =
  | { readonly state: 'unavailable' }
  | {
      readonly state: 'observed';
      readonly candidates: readonly {
        readonly name: string;
        readonly description?: string;
      }[];
    };

/** Logical catalog for one committed call on one run. No fallback to sibling events. */
export function offeredToolCandidates(
  events: readonly CapturedEventLike[],
  selected: { readonly runId: string; readonly runtimeStageId: string },
): OfferedToolCandidates {
  const { runId, runtimeStageId } = selected;
  if (
    typeof runId !== 'string' ||
    !runId.trim() ||
    typeof runtimeStageId !== 'string' ||
    !runtimeStageId.trim()
  ) {
    return { state: 'unavailable' };
  }
  const starts = events.filter(
    ({ type, meta }) =>
      type === 'agentfootprint.stream.llm_start' &&
      meta.runId === runId &&
      meta.runtimeStageId === runtimeStageId,
  );
  if (starts.length !== 1) return { state: 'unavailable' };
  const payload = starts[0].payload as { toolsCount?: unknown; tools?: unknown } | undefined;
  const tools = payload?.tools;
  if (payload?.toolsCount === 0 && tools === undefined)
    return { state: 'observed', candidates: [] };
  if (!Array.isArray(tools) || tools.length !== payload?.toolsCount)
    return { state: 'unavailable' };
  const candidates: { name: string; description?: string }[] = [];
  const names = new Set<string>();
  for (const tool of tools as { name?: unknown; description?: unknown }[]) {
    if (
      typeof tool?.name !== 'string' ||
      !tool.name ||
      names.has(tool.name) ||
      (tool.description !== undefined && typeof tool.description !== 'string')
    ) {
      return { state: 'unavailable' };
    }
    names.add(tool.name);
    candidates.push({
      name: tool.name,
      ...(tool.description !== undefined && { description: tool.description }),
    });
  }
  return { state: 'observed', candidates };
}

/**
 * Extract LLM-call step ids from captured typed events: the
 * `meta.runtimeStageId` of every `agentfootprint.stream.llm_start`
 * envelope, deduplicated in event order. Collect events with
 * `agent.on('*', (e) => events.push(e))`.
 */
export function llmCallIdsFromEvents(
  events: readonly { readonly type: string; readonly meta: { readonly runtimeStageId: string } }[],
): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const event of events) {
    if (event.type !== 'agentfootprint.stream.llm_start') continue;
    const id = event.meta.runtimeStageId;
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}
