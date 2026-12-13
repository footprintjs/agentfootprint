/**
 * anthropicCacheWire — the cache↔wire translation both Anthropic adapters share.
 *
 * Pattern: extracted helper (was module-private inside BrowserAnthropicProvider).
 * Role:    Outer ring. Three jobs, one file:
 *   1. `ANTHROPIC_PROMPT_CACHING` — what every adapter on this wire DECLARES
 *      (`LLMProvider.promptCaching`): explicit breakpoints, four per request,
 *      usage reported. The agent chooses its cache strategy from it.
 *   2. `applyCacheMarkers` — stamp `cache_control` onto an Anthropic request
 *      body where the framework's `CacheMarker`s point.
 *   3. `readCacheUsage` — lift Anthropic's cache token counts off a response
 *      usage payload into the port's `cacheRead` / `cacheWrite` fields.
 *
 * Why it exists: the server adapter (`AnthropicProvider`) used to drop
 * `LLMRequest.cacheMarkers` on the floor and report no cache tokens, so on
 * the server path a byte-identical prompt prefix could neither be cached nor
 * even OBSERVED as uncached — only the browser half kept its side of the
 * contract. One module serving every adapter on this wire removes the gap
 * and prevents byte-twin drift between them. The declaration lives here for
 * the same reason: the three adapters that build this body
 * (`anthropic()`, `browserAnthropic()`, `invokeModelGateway()`) make one
 * promise, written once.
 *
 * @example
 *   const indexMap: number[] = [];
 *   const body = { model, max_tokens, messages: toAnthropicMessages(req.messages, indexMap) };
 *   if (req.cacheMarkers?.length) applyCacheMarkers(body, req.cacheMarkers, indexMap, model);
 *   // ...and on the way back:
 *   return { usage: { input, output, ...readCacheUsage(message.usage) } };
 */

import type { CacheMarker, PromptCaching } from '../../cache/types.js';
import { splitSystemPrompt, splitTurnCheckpoint } from './systemPromptSplit.js';

const MAX_BREAKPOINTS = 4;

// ─── The declaration ────────────────────────────────────────────────

/**
 * What an adapter on the Anthropic Messages wire promises about prompt
 * caching: it writes `cache_control` where the request's markers point
 * (`applyCacheMarkers`), the API honours at most four such breakpoints per
 * request, and the response's cache token counts reach the port
 * (`readCacheUsage`).
 *
 * Declared by the adapter, not looked up by its name — so `withRetry(anthropic())`
 * or an application's own wrapper keeps caching by forwarding this one field.
 */
export const ANTHROPIC_PROMPT_CACHING: PromptCaching = Object.freeze({
  mode: 'breakpoints',
  maxBreakpoints: MAX_BREAKPOINTS,
  reportsUsage: true,
});

// ─── Marker application ─────────────────────────────────────────────

/**
 * Where each request message ended up in the provider body — `-1` for one
 * that did not survive the transform.
 *
 * This exists because the two arrays are NOT the same length or the same
 * order: a `role: 'system'` message is dropped (system is a separate
 * top-level field) and consecutive `role: 'tool'` messages are coalesced
 * into ONE user turn. A `CacheMarker{field:'messages'}` names a position in
 * `LLMRequest.messages`, so without this map it would be applied by ordinal
 * into a differently-indexed array and land on the wrong turn — silently,
 * and further off the more tool round-trips the conversation has had.
 */
export type MessageIndexMap = readonly number[];

/** The one wire shape Anthropic accepts for a cache boundary. */
export type AnthropicCacheControl = { type: 'ephemeral'; ttl?: '1h' };

/**
 * The slice of an Anthropic request body that markers touch. Structural on
 * purpose: each adapter keeps its own full body interface, and this module
 * must not become a third place that re-declares the whole wire.
 */
interface MarkableBody {
  system?: unknown;
  tools?: unknown[];
  messages: Array<{ role: string; content: unknown }>;
}

type WireMarker = Pick<
  CacheMarker,
  'field' | 'boundaryIndex' | 'ttl' | 'prefixChars' | 'turnCheckpoint'
>;

/** Resolve both offsets on the original text before converting it to blocks.
 * A named marker can never stand in for the ordinary system breakpoint. */
function systemBlocks(
  text: string,
  stable: WireMarker,
  control: AnthropicCacheControl,
  markers: readonly WireMarker[],
  model: string | undefined,
) {
  const cut = splitSystemPrompt(text, stable.prefixChars);
  if (!cut) return [{ type: 'text', text, cache_control: control }];
  const first = { type: 'text', text: cut[0], cache_control: control };
  const system =
    markers.length <= MAX_BREAKPOINTS ? markers.filter((m) => m.field === 'system') : [];
  const turn = system.find((m) => m.turnCheckpoint);
  const parts =
    model !== undefined &&
    system.length === 2 &&
    turn?.ttl === 'short' &&
    turn.boundaryIndex === stable.boundaryIndex + 1 &&
    splitTurnCheckpoint(cut, turn, model);
  if (!parts) return [first, { type: 'text', text: cut[1] }];
  const [memory, tail] = parts;
  return [
    first,
    { type: 'text', text: memory, cache_control: { type: 'ephemeral' } },
    ...(tail ? [{ type: 'text', text: tail }] : []),
  ];
}

/**
 * Apply `CacheMarker[]` to an Anthropic request body in-place.
 *
 * Per-field positional rules (Anthropic API):
 *   - `system`: convert from `string` → array of text blocks. A marker with
 *     `prefixChars` cuts the prompt there (`systemPromptSplit.ts`) and marks
 *     the FIRST block, so only the stable prefix is cached and a change after
 *     it rewrites nothing before it. An admitted turn checkpoint marks the next
 *     block separately. Without a cut the whole prompt is one marked block.
 *   - `tools`: mark the tool at `boundaryIndex` (clamped to last tool).
 *   - `messages`: mark the LAST content block of the LAST message in the
 *     cacheable prefix. Anthropic only honors `cache_control` there.
 *
 * `messageIndexMap` translates the marker's index — a position in
 * `LLMRequest.messages` — into a position in `body.messages`. A message that
 * did not survive the transform (`-1`, a system message) cannot be marked at
 * all; silently marking its neighbour would claim a boundary nobody asked for.
 *
 * Markers arrive already clamped to the declared `maxBreakpoints` (four, see
 * `ANTHROPIC_PROMPT_CACHING`) by `BreakpointCacheStrategy`. A direct request
 * over that limit cannot add a named point at the expense of ordinary ones.
 */
export function applyCacheMarkers(
  body: MarkableBody,
  markers: readonly WireMarker[],
  messageIndexMap?: MessageIndexMap,
  model?: string,
): void {
  for (const m of markers) {
    if (m.turnCheckpoint) continue;
    const cacheControl: AnthropicCacheControl =
      m.ttl === 'long' ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' };
    if (m.field === 'system') {
      if (typeof body.system === 'string') {
        body.system = systemBlocks(body.system, m, cacheControl, markers, model);
      }
    } else if (m.field === 'tools' && body.tools && body.tools.length > 0) {
      const idx = Math.min(m.boundaryIndex, body.tools.length - 1);
      const tool = body.tools[idx] as { cache_control?: AnthropicCacheControl };
      tool.cache_control = cacheControl;
    } else if (m.field === 'messages' && body.messages.length > 0) {
      // Translate first: the marker names a request-message position, and a
      // message that did not survive the transform cannot be marked at all.
      const mapped = messageIndexMap?.[m.boundaryIndex];
      if (messageIndexMap !== undefined && (mapped === undefined || mapped < 0)) continue;
      const msgIdx = Math.min(mapped ?? m.boundaryIndex, body.messages.length - 1);
      const msg = body.messages[msgIdx];
      if (typeof msg.content === 'string') {
        // String content → wrap in array so we can attach cache_control.
        msg.content = [{ type: 'text', text: msg.content, cache_control: cacheControl }];
      } else if (Array.isArray(msg.content) && msg.content.length > 0) {
        const last = msg.content[msg.content.length - 1] as Record<string, unknown>;
        last.cache_control = cacheControl;
      }
    }
  }
}

// ─── Usage read-back ────────────────────────────────────────────────

/**
 * Anthropic reports cache traffic on the response usage object:
 * `cache_read_input_tokens` (prefix served from cache) and
 * `cache_creation_input_tokens` (prefix written to cache this call).
 * Both are ABSENT when the request carried no cache_control.
 */
export interface AnthropicUsageWire {
  readonly cache_read_input_tokens?: number;
  readonly cache_creation_input_tokens?: number;
}

/**
 * Lift Anthropic's cache counts into the port's optional `cacheRead` /
 * `cacheWrite` fields. Absent stays absent — an adapter must never invent a
 * zero for a number the provider did not report (that is the difference
 * between "no cache traffic" and "nobody measured").
 */
export function readCacheUsage(usage: AnthropicUsageWire | undefined): {
  cacheRead?: number;
  cacheWrite?: number;
} {
  if (!usage) return {};
  return {
    ...(typeof usage.cache_read_input_tokens === 'number' && {
      cacheRead: usage.cache_read_input_tokens,
    }),
    ...(typeof usage.cache_creation_input_tokens === 'number' && {
      cacheWrite: usage.cache_creation_input_tokens,
    }),
  };
}
