import {
  cacheHistoryFor,
  type CacheDecisionState,
  type CacheSystemSource,
  type CacheToolSource,
} from '../../../cache/CacheDecisionSubflow.js';
import type { CacheGateState } from '../../../cache/CacheGateDecider.js';
import type { Injection } from '../../../injection-engine/types.js';
import type { LLMMessage, LLMToolSchema } from '../../../provider-contract/types.js';
import type { AgentChartDeps } from '../chartContract.js';
import { contributingPieces, type SystemPromptPiece } from '../composeRequest.js';
import type { AgentState } from '../types.js';

/** Map the same post-window cache inputs for the flat and grouped charts. */
export function cacheMountInput(
  parent: Readonly<Partial<AgentState>>,
  deps: Pick<AgentChartDeps, 'maxIterations' | 'systemPromptCachePolicy' | 'registryToolsAtBuild'>,
): Omit<CacheDecisionState, 'cacheMarkers'> & CacheGateState {
  const activeInjections = (parent.activeInjections as readonly Injection[] | undefined) ?? [];
  const served = parent.dynamicToolSchemas as readonly LLMToolSchema[] | undefined;
  const pieces = parent.systemPromptInjections as readonly SystemPieceRecord[] | undefined;
  return {
    activeInjections,
    iteration: (parent.iteration as number | undefined) ?? 1,
    maxIterations: (parent.maxIterations as number | undefined) ?? deps.maxIterations,
    userMessage: (parent.userMessage as string | undefined) ?? '',
    ...(parent.lastToolResult !== undefined && {
      lastToolName: (parent.lastToolResult as { toolName: string } | undefined)?.toolName,
    }),
    cumulativeInputTokens: (parent.totalInputTokens as number | undefined) ?? 0,
    systemPromptCachePolicy: deps.systemPromptCachePolicy,
    cachingDisabled: (parent.cachingDisabled as boolean | undefined) ?? false,
    // The window AS IT WILL BE SENT (7.21). A cache marker for messages
    // names a position in the request's message array, so it has to be
    // computed against that array — post-window, post-delivery — and not
    // against a count of injections, which used to point at the wrong message.
    cacheHistory: cacheHistoryFor((parent.history as readonly LLMMessage[] | undefined) ?? []),
    // The served tool list's sources, in wire order: the tools breakpoint is a
    // position in that list, so it is computed against it.
    ...(served !== undefined && {
      toolSources: toolSourcesOf(served, deps.registryToolsAtBuild?.() ?? [], activeInjections),
    }),
    // The system prompt's pieces, in the order they are joined: the system
    // breakpoint is a position in that list, so it is computed against it.
    ...(pieces !== undefined && { systemSources: systemSourcesOf(pieces, activeInjections) }),
    // CacheGate reads these values. The main loop updates skillHistory and
    // does not map it back out of the cache subflow.
    recentHitRate: parent.recentHitRate as number | undefined,
    skillHistory: (parent.skillHistory as readonly (string | undefined)[] | undefined) ?? [],
  };
}

/** What the classifier reads of a committed system-prompt record. */
type SystemPieceRecord = SystemPromptPiece & {
  readonly source?: string;
  readonly sourceId?: string;
};

/**
 * Who wrote each piece of the joined system prompt, in join order — the
 * records `joinSystemPrompt` keeps (`contributingPieces`), read by the names
 * the system-prompt slot stamped on them: `source: 'base'` with no `sourceId`
 * is the base prompt (the run's appended text names itself, and is `other`),
 * a `sourceId` naming an active injection is that injection, and anything
 * else (a retained body of a skill no longer active, a piece nothing active
 * answers for) is `other`.
 */
export function systemSourcesOf(
  pieces: readonly SystemPieceRecord[],
  activeInjections: readonly Injection[],
): CacheSystemSource[] {
  const flavorById = new Map(activeInjections.map((inj) => [inj.id, inj.flavor]));
  return contributingPieces(pieces).map((piece) => {
    // The base prompt carries no sourceId; the run's appended text is base
    // text too, but it changes between runs, so it is `other`.
    if (piece.source === 'base' && piece.sourceId === undefined) return { channel: 'base' };
    const flavor = piece.sourceId === undefined ? undefined : flavorById.get(piece.sourceId);
    // The record's source must BE that injection's flavor: an id alone could
    // be shared by a piece the injection did not write (the run's appended
    // text names itself `appendedInstructions`, which an app may also use).
    return flavor === undefined || piece.sourceId === undefined || piece.source !== flavor
      ? { channel: 'other' }
      : { channel: 'injection', id: piece.sourceId, flavor };
  });
}

/**
 * Where each served tool came from, judged by its bytes — no new state.
 *
 * A tool is `registry` when its name and description equal the registry's
 * schema as built, and `skill` when they equal a tool of an active injection
 * (that injection's id). Anything else is `other`: a tool provider's (which
 * also wins a shared name), a step banner's re-description, the skill
 * catalog's per-turn `read_skill` text, the framework's step door. Comparing
 * the description, not just the name, is what keeps a re-described tool out
 * of the cached prefix.
 */
export function toolSourcesOf(
  served: readonly LLMToolSchema[],
  registry: readonly LLMToolSchema[],
  activeInjections: readonly Injection[],
): CacheToolSource[] {
  const registryDescription = new Map(registry.map((t) => [t.name, t.description]));
  return served.map((schema) => {
    if (registryDescription.get(schema.name) === schema.description) return { channel: 'registry' };
    const owner = activeInjections.find((inj) =>
      (inj.inject.tools ?? []).some(
        (t) => t.schema.name === schema.name && t.schema.description === schema.description,
      ),
    );
    return owner !== undefined ? { channel: 'skill', id: owner.id } : { channel: 'other' };
  });
}
