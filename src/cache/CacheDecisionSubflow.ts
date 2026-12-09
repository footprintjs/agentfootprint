/**
 * CacheDecision subflow — provider-agnostic translation from
 * `activeInjections + DSL directives` → `CacheMarker[]`.
 *
 * This is the core "policy → markers" Lego layer. It runs every
 * iteration (after slot subflows produce their output, before the
 * CacheGate decider). Pure transform: no IO, no LLM calls, no
 * provider knowledge.
 *
 * Algorithm:
 *   1. Build a `CachePolicyContext` from agent state
 *   2. For each injection in `activeInjections`, evaluate its
 *      `metadata.cache` directive against the context → cacheable boolean
 *   3. For each slot (system / tools / messages):
 *      a. Walk the slot's contributions in order
 *      b. Find the LAST index that's contiguous-from-start cacheable
 *      c. Emit one CacheMarker at that boundary if any cacheable
 *   4. The moving breakpoint: when EVERYTHING the policies govern before
 *      the conversation is cacheable — every tools entry, every system
 *      entry, every delivered message — mark the conversation's LAST
 *      message, so the next call (which repeats the conversation and
 *      appends to it) reads the whole prefix back. See
 *      `conversationTailMarker`.
 *
 * Nothing is marked when the tool schemas change on every call
 * (`toolsVaryPerCall`, the findings offer): tools render first on a
 * breakpoint wire, so every breakpoint would pay the write premium on bytes
 * the next call does not send.
 *
 * Each marker is provider-agnostic. Provider strategy translates
 * to wire format in Phase 6+.
 *
 * Special case — base system prompt: the agent's
 * `agent.getSystemPromptCachePolicy()` value is folded in at index 0
 * of the system slot. Always-on injections (Steering / Fact /
 * always-active rules) follow.
 */

import type { TypedScope } from 'footprintjs';
import type { CacheMarker, CachePolicy, CachePolicyContext } from './types.js';
import type { LLMMessage } from '../provider-contract/types.js';
import type { ActiveInjection, Injection } from '../injection-engine/types.js';
import { iterationsRemainingOf } from '../lib/iterationBudget.js';

interface CacheHistory {
  readonly length: number;
  readonly deliveries: readonly {
    readonly index: number;
    readonly injectionId: string;
    readonly flavor: NonNullable<LLMMessage['injectedBy']>['flavor'];
  }[];
}

/** Carry post-window positions across the cache mount without copying the conversation. */
export function cacheHistoryFor(history: readonly LLMMessage[]): CacheHistory {
  const deliveries: CacheHistory['deliveries'][number][] = [];
  for (const [index, message] of history.entries()) {
    const by = message.injectedBy;
    if (by !== undefined)
      deliveries.push({ index, injectionId: by.injectionId, flavor: by.flavor });
  }
  return { length: history.length, deliveries };
}

/**
 * Subflow scope state. Set via inputMapper from the agent's parent
 * scope; produces `cacheMarkers` consumed by the BuildLLMRequest stage.
 */
export interface CacheDecisionState {
  // ── Inputs (set by parent scope's inputMapper) ────────────────
  readonly activeInjections: readonly Injection[];
  readonly iteration: number;
  readonly maxIterations: number;
  readonly userMessage: string;
  readonly lastToolName?: string;
  /**
   * Cumulative input tokens spent across all LLM calls in THIS
   * `agent.run()` invocation only. Resets at the start of each turn
   * (each `agent.run()` call). Predicates can use this for budget-
   * aware cache invalidation (e.g., "flush cache after 50K tokens").
   */
  readonly cumulativeInputTokens: number;
  /**
   * Base system prompt's cache policy (from
   * `agent.getSystemPromptCachePolicy()`). Folded in at index 0 of
   * the system slot's cache evaluation, ahead of any always-on
   * injections.
   */
  readonly systemPromptCachePolicy: CachePolicy;
  /** Global kill switch. When `true`, subflow emits zero markers. */
  readonly cachingDisabled: boolean;
  /** Post-window conversation length and delivered positions, before request-only lines are restored. */
  readonly cacheHistory?: CacheHistory;
  /**
   * `true` when the tool schemas are re-decorated on every call — the
   * findings offer (`.findings()`) binds the served result ids into every
   * tool's `_findings` schema, newest first, so the list changes whenever a
   * result is served. Tools render FIRST on a breakpoint wire (Anthropic:
   * tools → system → messages), so no prefix through them repeats from one
   * tool-calling iteration to the next, and every breakpoint would pay the
   * cache-write premium on bytes the next call does not send — measured on
   * the inputs bench (`bench/cache`), 97% of request bytes marked and 5% of
   * the repeat calls' bytes read back. The
   * decision places none. Absent ≡ `false`. The agent charts pass it at BUILD
   * time (`cacheDecisionStage`), never through scope.
   */
  readonly toolsVaryPerCall?: boolean;
  /**
   * Who put each tool on the wire, in WIRE order — one entry per tool the
   * request will carry (the tools slot's served list, classified by
   * `buildCacheSubflow/mountInput.ts · toolSourcesOf`). The `tools` marker's
   * `boundaryIndex` is a position in that list, so it is computed against
   * it: the stable prefix runs through registry tools (the agent's own, under
   * the base system prompt's policy) and tools of an active injection whose
   * policy is cacheable this iteration, and stops at the
   * first `other` tool — a tool provider re-lists per call, a step banner
   * re-describes, the framework's step door comes and goes, so none is
   * known to repeat (fail-closed). Absent, no tools marker is placed.
   */
  readonly toolSources?: readonly CacheToolSource[];
  /**
   * Who wrote each piece of the system prompt, in WIRE order — one entry per
   * piece the joined prompt carries (the system-prompt slot's committed
   * records, classified by `buildCacheSubflow/mountInput.ts ·
   * systemSourcesOf`). The `system` marker's `boundaryIndex` is a position in
   * that list: the stable prefix runs through the base prompt (under its own
   * policy) and pieces of an active injection whose policy is cacheable this
   * iteration, and stops at the first piece that is neither (fail-closed).
   * The request stage turns the position into a length of the joined string
   * (`CacheMarker.prefixChars`), so the provider caches that prefix and not
   * the whole prompt. Absent, no system marker is placed.
   */
  readonly systemSources?: readonly CacheSystemSource[];
  // ── Output ────────────────────────────────────────────────────
  cacheMarkers: readonly CacheMarker[];
  /**
   * Why the decision left the conversation-tail marker off this iteration —
   * written ONLY when it did, on the decision's own (`sf-cache`) record, so a
   * reader of a run with no `messages` tail marker can see the rule that
   * withheld it instead of guessing. Fixed text naming the entry that failed
   * (its flavor and id, or the base prompt), never content. Not written when
   * caching is off, when the tool schemas vary per call (both run-wide facts
   * already on the record), or when there is no conversation to mark.
   */
  cacheTailWithheld?: string;
}

/**
 * The source of one system-prompt piece: the base prompt, an injection (its
 * id and flavor), or anything else — a piece no active injection answers for.
 */
export type CacheSystemSource =
  | { readonly channel: 'base' }
  | { readonly channel: 'injection'; readonly id: string; readonly flavor: string }
  | { readonly channel: 'other' };

/**
 * The source of one served tool: the agent's registry, an active injection
 * (its id), or anything else — a tool provider, a re-described tool, the
 * framework's step door — none of which is known to repeat.
 */
export type CacheToolSource =
  | { readonly channel: 'registry' }
  | { readonly channel: 'skill'; readonly id: string }
  | { readonly channel: 'other' };

/**
 * Evaluate a `CachePolicy` against the current context.
 * Returns `true` if the policy says THIS iteration's content is cacheable.
 */
export function evaluateCachePolicy(policy: CachePolicy, ctx: CachePolicyContext): boolean {
  if (policy === 'always') return true;
  if (policy === 'never') return false;
  if (policy === 'while-active') {
    // Membership in `activeInjections` IS being-active. By the time
    // the subflow walks an injection, the InjectionEngine has already
    // confirmed it's active for THIS iteration. So 'while-active'
    // policy → cacheable while in the list.
    return true;
  }
  if (typeof policy === 'object' && policy !== null && 'until' in policy) {
    // Cache UNTIL predicate returns true. So cacheable iff !predicate.
    try {
      return !policy.until(ctx);
    } catch {
      // Failing predicates are treated as "do not cache" — fail-closed.
      // Avoids the failure mode where a buggy predicate accidentally
      // caches volatile content.
      return false;
    }
  }
  // Unknown policy form — fail-closed (don't cache).
  return false;
}

/**
 * Identify which slots an injection contributes to. An injection can
 * target multiple slots simultaneously (Skills target both system +
 * tools); we visit each contributing slot independently.
 */
export function injectionTargetSlots(
  injection: Injection,
): ReadonlyArray<'system' | 'tools' | 'messages'> {
  const slots: Array<'system' | 'tools' | 'messages'> = [];
  if (injection.inject.systemPrompt && injection.inject.systemPrompt.length > 0) {
    slots.push('system');
  }
  if (injection.inject.tools && injection.inject.tools.length > 0) {
    slots.push('tools');
  }
  if (injection.inject.messages && injection.inject.messages.length > 0) {
    slots.push('messages');
  }
  return slots;
}

/**
 * Pure transform: state → markers. Exported so tests can exercise
 * the algorithm directly without the FlowChartExecutor ceremony of
 * mounting the subflow as a child of a parent chart.
 *
 * The subflow body (`decide` below) is a thin wrapper that pulls
 * state from scope and delegates here.
 */
export function computeCacheMarkers(state: CacheDecisionInput): readonly CacheMarker[] {
  return decideCache(state).markers;
}

/** The decision's inputs — its state without the outputs it writes. */
export type CacheDecisionInput = Omit<CacheDecisionState, 'cacheMarkers' | 'cacheTailWithheld'>;

/** The markers, and — when the conversation-tail marker was left off — why. */
export interface CacheDecision {
  readonly markers: readonly CacheMarker[];
  readonly tailWithheld?: string;
}

/** Pure transform: state → markers + the tail's withheld reason. */
export function decideCache(state: CacheDecisionInput): CacheDecision {
  // Kill switch short-circuits immediately
  if (state.cachingDisabled || state.toolsVaryPerCall === true) return { markers: [] };

  const ctx: CachePolicyContext = {
    iteration: state.iteration,
    iterationsRemaining: iterationsRemainingOf(state.maxIterations, state.iteration),
    userMessage: state.userMessage,
    ...(state.lastToolName !== undefined && { lastToolName: state.lastToolName }),
    cumulativeInputTokens: state.cumulativeInputTokens,
  };

  // Per-slot list of {cacheable, reason}
  type SlotEntry = { readonly cacheable: boolean; readonly reason: string };
  const perSlot: Record<'system' | 'tools', SlotEntry[]> = {
    system: [],
    tools: [],
  };
  /** Cacheability by injection id — what the messages pass indexes with. */
  const cacheableById = new Map<string, boolean>();

  // Index 0 of system slot is the base system prompt
  perSlot.system.push({
    cacheable: evaluateCachePolicy(state.systemPromptCachePolicy, ctx),
    reason: 'base system prompt',
  });

  // Walk each active injection
  for (const inj of state.activeInjections) {
    // The policy the consumer declared. `metadata.cache` is where a full
    // `Injection` carries it; `cache` is where the scope-safe
    // `ActiveInjection` projection carries it (the projection drops
    // `metadata`, so reading only the former made every real run resolve to
    // 'never' — see ActiveInjection.cache).
    const policy =
      (inj.metadata?.cache as CachePolicy | undefined) ??
      ((inj as unknown as ActiveInjection).cache as CachePolicy | undefined) ??
      'never';
    const cacheable = evaluateCachePolicy(policy, ctx);
    const reason = `${inj.flavor}:${inj.id}`;
    cacheableById.set(inj.id, cacheable);
    for (const slot of injectionTargetSlots(inj)) {
      if (slot === 'messages') continue; // indexed against the wire, below
      perSlot[slot].push({ cacheable, reason });
    }
  }

  const markers: CacheMarker[] = [];
  const systemMarker = systemMarkerFor(
    cacheableById,
    perSlot.system[0]!.cacheable,
    state.systemSources,
  );
  if (systemMarker) markers.push(systemMarker);

  const toolsMarker = toolsMarkerFor(
    cacheableById,
    perSlot.system[0]!.cacheable,
    state.toolSources,
  );
  if (toolsMarker) markers.push(toolsMarker);

  const history = state.cacheHistory;
  if (history === undefined) return { markers };
  const messagesMarker = messagesMarkerFor(history, cacheableById);
  if (messagesMarker) markers.push(messagesMarker);

  const firstVolatile =
    perSlot.system.find((e) => !e.cacheable) ?? perSlot.tools.find((e) => !e.cacheable);
  const firstVolatileSlot =
    firstVolatile === undefined
      ? undefined
      : perSlot.system.includes(firstVolatile)
      ? 'system'
      : 'tools';
  const tail = conversationTailMarker(
    history,
    cacheableById,
    firstVolatile === undefined
      ? undefined
      : `the prefix is not cacheable: ${firstVolatileSlot} entry ${firstVolatile.reason} is not cacheable this iteration`,
  );
  if ('withheld' in tail) return { markers, tailWithheld: tail.withheld };
  if (tail.marker && tail.marker.boundaryIndex !== messagesMarker?.boundaryIndex)
    markers.push(tail.marker);
  return { markers };
}

/**
 * The `system` marker, computed against the WIRE piece list.
 *
 * It used to count the base prompt plus every active injection with system
 * text — a list the joined prompt does not always match (an agent with no
 * base prompt, a skill delivered by tool only, a retained skill body) — and
 * the provider ignored the count anyway, caching the WHOLE prompt under a
 * record that said "stable prefix". The boundary is now the last piece of
 * the stable prefix of the pieces the prompt is joined from (see
 * {@link CacheDecisionState.systemSources}).
 */
function systemMarkerFor(
  cacheableById: ReadonlyMap<string, boolean>,
  baseCacheable: boolean,
  systemSources: readonly CacheSystemSource[] | undefined,
): CacheMarker | undefined {
  if (systemSources === undefined) return undefined;
  let boundary = -1;
  for (const source of systemSources) {
    const stable =
      (source.channel === 'base' && baseCacheable) ||
      (source.channel === 'injection' && cacheableById.get(source.id) === true);
    if (!stable) break;
    boundary++;
  }
  if (boundary < 0) return undefined;
  const last = systemSources[boundary] as Exclude<CacheSystemSource, { channel: 'other' }>;
  return {
    field: 'system',
    boundaryIndex: boundary,
    ttl: 'short',
    reason:
      `system stable prefix (${boundary + 1} entries, ending at ` +
      `${last.channel === 'base' ? 'base system prompt' : `${last.flavor}:${last.id}`})`,
  };
}

/**
 * The `tools` marker, computed against the WIRE tool list.
 *
 * It used to be the count of tool-contributing injections, handed to the
 * provider as a position in `body.tools` — two index spaces under one name
 * (the messages marker's 7.21 bug, in the tools slot). With one skill
 * contributing tools the count was 0, so the breakpoint sat on the FIRST
 * tool however many followed it. The boundary is now the last tool of the
 * stable prefix of the served list (see {@link CacheDecisionState.toolSources}).
 */
function toolsMarkerFor(
  cacheableById: ReadonlyMap<string, boolean>,
  registryCacheable: boolean,
  toolSources: readonly CacheToolSource[] | undefined,
): CacheMarker | undefined {
  // No wire to index into → no tools marker (fail-closed). The old fallback
  // counted injection tools, which is exactly the index space this replaced.
  if (toolSources === undefined) return undefined;
  const sources = toolSources;
  let boundary = -1;
  for (const source of sources) {
    const stable =
      (source.channel === 'registry' && registryCacheable) ||
      (source.channel === 'skill' && cacheableById.get(source.id) === true);
    if (!stable) break;
    boundary++;
  }
  if (boundary < 0) return undefined;
  const last = sources[boundary]!;
  return {
    field: 'tools',
    boundaryIndex: boundary,
    ttl: 'short',
    reason:
      `tools stable prefix (${boundary + 1} of ${sources.length} tools, ending at ` +
      `${last.channel === 'skill' ? `skill:${last.id}` : 'the tool registry'})`,
  };
}

/**
 * The moving breakpoint — the conversation's LAST message, marked.
 *
 * An agent loop sends the whole conversation on every call and only ever
 * appends to it (the window stage is its one writer; a compaction is the
 * rare exception and simply misses once). So everything up to this call's
 * last message is the next call's prefix, byte for byte, and a breakpoint
 * here lets the next call read it back instead of paying for it again. The
 * index is a position in `history`, which is where `callLLM` puts the
 * conversation — request-only lines (the staged-refs nudge, the time line,
 * the evidence conclusion) are appended AFTER it and are never inside the
 * cached prefix, so a line that is gone on the next call cannot break it.
 *
 * Placed only when the prefix before the conversation is cacheable this
 * iteration — every system and tools entry (`prefixCacheable`) — and every
 * message an injection delivered into the conversation is too: on a
 * breakpoint wire this marker covers all of them, and marking past a piece
 * its policy calls volatile would write a cache entry the next call cannot
 * read. Fail-closed, like every other unknown in this file.
 */
function conversationTailMarker(
  history: CacheHistory,
  cacheableById: ReadonlyMap<string, boolean>,
  prefixVolatile: string | undefined,
): { readonly marker?: CacheMarker } | { readonly withheld: string } {
  // No conversation: nothing to mark, so nothing was withheld.
  if (history.length === 0) return {};
  if (prefixVolatile !== undefined) return { withheld: prefixVolatile };
  for (const { index, injectionId, flavor } of history.deliveries) {
    if (cacheableById.get(injectionId) !== true)
      return {
        withheld:
          `delivered message at wire index ${index} (${flavor}:${injectionId}) ` +
          'is not cacheable this iteration',
      };
  }
  const boundary = history.length - 1;
  return {
    marker: {
      field: 'messages',
      boundaryIndex: boundary,
      ttl: 'short',
      reason:
        `conversation tail through wire index ${boundary} — the moving breakpoint: the next ` +
        'call repeats this prefix and appends after it',
    },
  };
}

/**
 * The `messages` marker, computed against the ACTUAL wire array (7.21).
 *
 * The old version counted entries in a per-slot list of injections and handed
 * that count to providers who read it as a position in `request.messages` —
 * two different index spaces wearing one name. It could not be caught because
 * it could not fire: nothing had been able to target the messages slot since
 * 7.19.1. Delivery makes it reachable, so it is computed the only way that
 * can be true — from the array the marker points into.
 *
 * The prefix rule is unchanged in spirit, just re-anchored: walk the DELIVERED
 * messages in wire order from the first one, stop at the first that is not
 * cacheable this iteration, and name the last one that was. An injection that
 * delivered on an earlier iteration and is no longer active has no policy now,
 * so it counts as not cacheable — fail-closed, like every other unknown in
 * this file. No delivered message, or the first one not cacheable, means no
 * marker at all: the conversation itself declares no cache policy, and this
 * decision does not invent one for it.
 */
function messagesMarkerFor(
  history: CacheHistory,
  cacheableById: ReadonlyMap<string, boolean>,
): CacheMarker | undefined {
  let boundary = -1;
  let lastReason = '';
  let count = 0;
  for (const { index, injectionId, flavor } of history.deliveries) {
    if (cacheableById.get(injectionId) !== true) break;
    boundary = index;
    lastReason = `${flavor}:${injectionId}`;
    count++;
  }
  if (boundary < 0) return undefined;
  // The reason says what was actually CHECKED. The prefix physically includes
  // the conversation messages sitting between the delivered ones, and those are
  // safe to cache for a reason this function never evaluated — a committed turn
  // does not change — not because a policy said so. Claiming otherwise would
  // describe a stability nobody measured.
  return {
    field: 'messages',
    boundaryIndex: boundary,
    ttl: 'short',
    reason:
      `messages prefix through wire index ${boundary} ` +
      `(${count} cacheable delivered message${count === 1 ? '' : 's'}, ending at ${lastReason}; ` +
      `the conversation turns inside the prefix carry no policy of their own)`,
  };
}

/** What a chart knows about its own wire when it builds the decision stage. */
export interface CacheDecisionStageOptions {
  /**
   * The chart re-decorates every tool schema per call (the findings door) —
   * see {@link CacheDecisionState.toolsVaryPerCall}. A BUILD-time fact, so it
   * is closed over here rather than read from scope: an unarmed agent's
   * decision stage reads exactly the keys it always did.
   */
  readonly toolsVaryPerCall?: boolean;
}

/**
 * The decision stage, built for one chart. Thin scope-binding wrapper around
 * `computeCacheMarkers`, so it can serve as the ROOT stage of the `sf-cache`
 * subflow (a chart cannot start with a nested subflow) — no logic
 * duplication.
 */
export function cacheDecisionStage(
  options: CacheDecisionStageOptions = {},
): (scope: TypedScope<CacheDecisionState>) => void {
  const toolsVaryPerCall = options.toolsVaryPerCall === true;
  return (scope) => {
    const toolSources = scope.toolSources; // one tracked read
    const systemSources = scope.systemSources; // one tracked read
    const decision = decideCache({
      activeInjections: scope.activeInjections,
      iteration: scope.iteration,
      maxIterations: scope.maxIterations,
      userMessage: scope.userMessage,
      ...(scope.lastToolName !== undefined && { lastToolName: scope.lastToolName }),
      cumulativeInputTokens: scope.cumulativeInputTokens,
      systemPromptCachePolicy: scope.systemPromptCachePolicy,
      cachingDisabled: scope.cachingDisabled,
      cacheHistory: scope.cacheHistory,
      ...(toolSources !== undefined && { toolSources }),
      ...(systemSources !== undefined && { systemSources }),
      ...(toolsVaryPerCall && { toolsVaryPerCall: true }),
    });
    scope.cacheMarkers = decision.markers;
    // Value-conditional: a decision that placed the tail (or had none to
    // place) writes no key, so its record is what it always was.
    if (decision.tailWithheld !== undefined) scope.cacheTailWithheld = decision.tailWithheld;
  };
}

/** The decision stage for a chart whose tool schemas are stable per call. */
export const decideCacheMarkers: (scope: TypedScope<CacheDecisionState>) => void =
  cacheDecisionStage();

// NOTE: the cache decision is now the ROOT stage of the `sf-cache` subflow
// (see core/agent/buildCacheSubflow.ts) via the exported `decideCacheMarkers`
// above. The former standalone `cacheDecisionSubflow` FlowChart export was
// removed when the agent stopped mounting it directly — `computeCacheMarkers`
// + `decideCacheMarkers` are the reusable pieces.
