/** Converse cachePoint unions and usage, shared by complete and stream.
 * AWS contracts: /APIReference/API_runtime_{CachePointBlock,TokenUsage,Tool,
 * SystemContentBlock,ContentBlock}.html and /userguide/prompt-caching.html.
 * Model eligibility and TTL restrictions have one owner: bedrockModels.ts.
 */
import type { PromptCaching, CacheMarker } from '../../cache/types.js';
import type { BedrockCacheFacts } from './bedrockModels.js';
import { sha256Hex } from '../../lib/sha256.js';
import { splitSystemPrompt } from './systemPromptSplit.js';

export interface BedrockCachePoint {
  cachePoint: { type: 'default'; ttl?: '1h' };
}
export interface BedrockMessagePosition {
  readonly message: number;
  readonly content: number;
}
interface MarkableBody {
  modelId?: string;
  system?: unknown[];
  messages: { content: unknown[] }[];
  toolConfig?: { tools: unknown[] };
}
export interface BedrockCacheUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadInputTokens?: number;
  readonly cacheWriteInputTokens?: number;
}

export function bedrockPromptCaching(
  facts: BedrockCacheFacts | undefined,
): PromptCaching | undefined {
  return facts === undefined
    ? undefined
    : {
        mode: 'breakpoints',
        turnLayout: { longTtl: facts.longTtl },
        maxBreakpoints: facts.maxBreakpoints,
        reportsUsage: true,
        ...(!facts.tools && { fields: ['system', 'messages'] as const }),
      };
}

/** Translate only valid original boundaries; a dropped message never marks a
 * neighbor. Deduplicate, cap, then insert backwards so indices never shift.
 * TTLs follow wire order (tools → system → messages), independent of marker
 * arrival order: a long TTL after a short one is safely reduced to default.
 */
export function applyCacheMarkers(
  body: MarkableBody,
  markers: readonly CacheMarker[],
  facts: BedrockCacheFacts | undefined,
  positions: readonly (BedrockMessagePosition | undefined)[],
): number {
  if (facts === undefined) return 0;
  const boundaries = new Map<
    string,
    {
      array: unknown[];
      index: number;
      order: number;
      long: boolean;
      cut?: readonly [string, string];
    }
  >();
  let turn: CacheMarker | null | undefined;
  for (const marker of markers) {
    if (marker.turnCheckpoint) {
      turn = turn === undefined ? marker : null;
      continue;
    }
    if (!Number.isSafeInteger(marker.boundaryIndex) || marker.boundaryIndex < 0) continue;
    let array: unknown[] | undefined;
    let index = marker.boundaryIndex;
    let order = 0;
    let identity = '';
    let cut: readonly [string, string] | undefined;
    if (marker.field === 'tools' && facts.tools) {
      array = body.toolConfig?.tools;
      identity = `tools:${index}`;
    } else if (marker.field === 'system') {
      // The port carries one composed system string, as the Anthropic wire
      // does. A marker with `prefixChars` cuts it there (`systemPromptSplit.ts`)
      // so the cache point follows the stable prefix; without one, the point
      // follows the single block.
      array = body.system;
      index = 0;
      const text = (array?.[0] as { text?: unknown } | undefined)?.text;
      if (typeof text === 'string') cut = splitSystemPrompt(text, marker.prefixChars);
      order = 1;
      identity = 'system';
    } else if (marker.field === 'messages') {
      const position = positions[index];
      if (position === undefined) continue;
      array = body.messages[position.message]?.content;
      index = position.content;
      order = position.message + 2;
      identity = `message:${position.message}:${index}`;
    }
    if (array === undefined || index >= array.length || identity === '') continue;
    // A duplicate never upgrades a short cache request to a pricier long TTL.
    const previous = boundaries.get(identity);
    const long = marker.ttl === 'long' && facts.longTtl;
    boundaries.set(identity, {
      array,
      index,
      order,
      long: long && (previous?.long ?? true),
      ...(cut !== undefined && { cut }),
    });
    if (boundaries.size >= facts.maxBreakpoints) break;
  }
  const stable = boundaries.get('system')?.cut;
  const turnBlocks =
    stable && boundaries.size < facts.maxBreakpoints && turn
      ? namedBlocks(stable, turn, body.modelId)
      : undefined;
  const selected = [...boundaries.values()]
    .sort((a, b) => a.order - b.order || a.index - b.index)
    .slice(0, facts.maxBreakpoints);
  let shortSeen = false;
  const points = selected.map((boundary) => {
    if (turnBlocks && boundary.order > 1) shortSeen = true;
    const long = boundary.long && !shortSeen;
    if (!long) shortSeen = true;
    const point: BedrockCachePoint = {
      cachePoint: { type: 'default', ...(long && { ttl: '1h' as const }) },
    };
    return { ...boundary, point };
  });
  for (const { array, index, point, cut } of points.reverse()) {
    if (cut !== undefined)
      array.splice(0, 1, { text: cut[0] }, ...(turnBlocks ?? [{ text: cut[1] }]));
    array.splice(index + 1, 0, point);
  }
  return points.length + (turnBlocks ? 1 : 0);
}

/** Split only the suffix of the admitted stable cut, on the final command. */
function namedBlocks(
  stable: readonly [string, string],
  marker: CacheMarker,
  model: string | undefined,
) {
  const cut = marker.prefixChars;
  const text = stable.join('');
  if (
    marker.field !== 'system' ||
    !marker.turnCheckpoint ||
    marker.turnCheckpoint.model !== model ||
    cut === undefined ||
    !Number.isSafeInteger(cut) ||
    cut <= stable[0].length ||
    cut > text.length ||
    marker.turnCheckpoint.promptDigest !== sha256Hex(text)
  )
    return undefined;
  const middle = text.slice(stable[0].length, cut);
  const tail = text.slice(cut);
  if (!middle.trim() || (tail && !tail.trim())) return undefined;
  return [{ text: middle }, { cachePoint: { type: 'default' } }, ...(tail ? [{ text: tail }] : [])];
}

/** Present zero is measured; absent or malformed cache counters stay absent.
 * inputTokens is fresh input (AWS excludes both cache reads and writes), the
 * same semantics the port cache meter expects from Anthropic's adapter. */
export function readCacheUsage(usage: BedrockCacheUsage | undefined): {
  cacheRead?: number;
  cacheWrite?: number;
} {
  const count = (value: number | undefined): value is number =>
    Number.isSafeInteger(value) && (value as number) >= 0;
  return {
    ...(count(usage?.cacheReadInputTokens) && { cacheRead: usage?.cacheReadInputTokens }),
    ...(count(usage?.cacheWriteInputTokens) && { cacheWrite: usage?.cacheWriteInputTokens }),
  };
}
