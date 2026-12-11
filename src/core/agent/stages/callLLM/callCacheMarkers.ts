import type { TypedScope } from 'footprintjs';
import type { CacheMarker, CacheStrategy } from '../../../../cache/types.js';
import { sha256Hex } from '../../../../lib/sha256.js';
import { memoryInjectionKey, retrievalEvidenceKey } from '../../../../memory/define.types.js';
import { contributingPieces, joinSystemPrompt } from '../../composeRequest.js';
import { memoryRecallInjections, type MemoryRecallSource } from '../../memoryRecallInjections.js';
import { replayCacheMarkers } from '../../requestTurn/replayPrefix.js';
import type { AgentState } from '../../types.js';
import { systemPrefixMarkers, type NamedSystemPiece } from './systemCachePrefix.js';
import type { CallLLMStageDeps } from './types.js';

/** Confirm the selected block came from the mount. An active injection with a
 * colliding identity cannot authorize a mounted memory anywhere in the prefix. */
function mountedTarget(
  scope: TypedScope<AgentState>,
  memories: readonly MemoryRecallSource[],
  selectedId: string,
  prefix: readonly NamedSystemPiece[],
): string | undefined {
  const activeIds = new Set((scope.activeInjections ?? []).map((injection) => injection.id));
  const prefixIds = new Set(prefix.map((piece) => piece.sourceId));
  let selected: string | undefined;
  for (const memory of memories) {
    const key = memoryInjectionKey(memory.id);
    const evidence = retrievalEvidenceKey(memory.id);
    const retrieval = scope.$getValue(evidence);
    const records = memoryRecallInjections({ [key]: scope.$getValue(key), [evidence]: retrieval }, [
      memory,
    ]);
    for (const record of records) {
      if (prefixIds.has(record.id) && activeIds.has(record.id)) return undefined;
      if (record.id !== selectedId) continue;
      if (
        selected !== undefined ||
        record.flavor !== 'memory' ||
        record.id !== 'memory:' + memory.id ||
        retrieval !== undefined
      )
        return undefined;
      selected = record.inject.systemPrompt;
    }
  }
  return selected;
}

export function callCacheMarkers(
  scope: TypedScope<AgentState>,
  deps: CallLLMStageDeps,
  strategy: CacheStrategy,
  model: string,
  replay: Parameters<typeof replayCacheMarkers>[1],
  committed: readonly NamedSystemPiece[],
  sent: readonly NamedSystemPiece[],
  prompt: string,
): readonly CacheMarker[] {
  const candidates = replayCacheMarkers(scope.cacheMarkers ?? [], replay);
  const ordinary = systemPrefixMarkers(candidates, committed, sent, prompt);
  if (
    !deps.runConfigured ||
    !strategy.turnLayout ||
    deps.cacheStrategyIsOverride ||
    replay ||
    deps.reliability?.providers?.length ||
    !ordinary.length
  )
    return ordinary;
  const layout = scope.resolvedCacheLayout;
  if (!layout) return ordinary;
  const selected =
    layout.stablePrefixTtl === 'long' && strategy.turnLayout.longTtl
      ? ordinary.map((m) => (m.field === 'messages' ? m : { ...m, ttl: 'long' as const }))
      : ordinary;
  const stable = ordinary.find((m) => m.field === 'system');
  if (!layout.afterMemory || !stable?.prefixChars || !deps.layoutMemories?.length) return selected;
  const before = contributingPieces(committed);
  const after = contributingPieces(sent);
  const id = 'memory:' + layout.afterMemory;
  const target = (p: NamedSystemPiece) => p.source === 'memory' && p.sourceId === id;
  const end = before.findIndex(target);
  if (
    // The ordinary cache decision owns every preceding piece. Only the next one is granted here.
    end !== stable.boundaryIndex + 1 ||
    before.filter(target).length !== 1 ||
    after.filter(target).length !== 1 ||
    joinSystemPrompt(after) !== prompt
  )
    return selected;
  const prefix = before.slice(0, end + 1);
  if (mountedTarget(scope, deps.layoutMemories, id, prefix) !== before[end]?.rawContent)
    return selected;
  for (let i = 0; i <= end; i++) {
    const p = before[i];
    const q = after[i];
    if (
      !p ||
      !q ||
      p.source !== q.source ||
      p.sourceId !== q.sourceId ||
      p.rawContent !== q.rawContent
    )
      return selected;
  }
  const cut = joinSystemPrompt(after.slice(0, end + 1)).length;
  if (
    !before[end]?.rawContent.trim() ||
    !prompt.slice(stable.prefixChars, cut).trim() ||
    (cut < prompt.length && !prompt.slice(cut).trim())
  )
    return selected;
  return [
    ...selected,
    {
      field: 'system',
      boundaryIndex: end,
      prefixChars: cut,
      ttl: 'short',
      reason: 'named turn memory',
      turnCheckpoint: { model, promptDigest: sha256Hex(prompt) },
    },
  ];
}
