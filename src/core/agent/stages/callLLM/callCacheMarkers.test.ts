import { describe, it, expect } from 'vitest';
import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../types.js';
import { joinSystemPrompt } from '../../composeRequest.js';
import { cacheStrategyFor } from '../../../../cache/cacheStrategyFor.js';
import type { CacheMarker, PromptCaching } from '../../../../cache/types.js';
import { memoryInjectionKey } from '../../../../memory/define.types.js';
import { callCacheMarkers } from './callCacheMarkers.js';
import type { NamedSystemPiece } from './systemCachePrefix.js';

const base = { source: 'base', rawContent: 'Base.' };
const block = { source: 'memory', sourceId: 'memory:x', rawContent: 'Equal 🪨' };
const twin = { ...block, sourceId: 'memory:y' };
const original = [base, block, twin];
const marks: CacheMarker[] = [
  { field: 'system', ttl: 'short', boundaryIndex: 0, reason: 'stable' },
  { field: 'messages', ttl: 'short', boundaryIndex: 0, reason: 'tail' },
];
const capable = {
  mode: 'breakpoints',
  reportsUsage: true,
  maxBreakpoints: 4,
  turnLayout: { longTtl: true },
} as const;
function derive({
  sent = original,
  committed = original,
  caching = capable,
  clash = false,
  override = false,
  replay,
}: {
  sent?: readonly NamedSystemPiece[];
  committed?: readonly NamedSystemPiece[];
  caching?: PromptCaching;
  clash?: boolean;
  override?: boolean;
  replay?: Parameters<typeof callCacheMarkers>[4];
} = {}) {
  const strategy = cacheStrategyFor({ name: 'synthetic', promptCaching: caching });
  const scope = {
    cacheMarkers: marks,
    resolvedCacheLayout: { afterMemory: 'x', stablePrefixTtl: 'long' },
    activeInjections: clash ? [{ id: 'memory:x' }] : [],
    $getValue: (k: string) =>
      [memoryInjectionKey('x'), memoryInjectionKey('y')].includes(k)
        ? [{ role: 'system', content: block.rawContent }]
        : undefined,
  } as unknown as TypedScope<AgentState>;
  return callCacheMarkers(
    scope,
    {
      provider: {
        name: 'synthetic',
        async complete() {
          throw Error('unexpected call');
        },
      },
      model: 'model',
      maxIterations: 1,
      cacheStrategy: strategy,
      toolSchemas: [],
      runConfigured: true,
      layoutMemories: [{ id: 'x' }, { id: 'y' }],
      ...(override && { cacheStrategyIsOverride: true }),
    },
    strategy,
    'model',
    replay,
    committed,
    sent,
    joinSystemPrompt(sent),
  );
}
describe('named system checkpoint identity', () => {
  it('binds the exact mounted name, including same-text siblings and Unicode', () => {
    expect(derive().at(-1)).toMatchObject({
      boundaryIndex: 1,
      prefixChars: joinSystemPrompt([base, block]).length,
      turnCheckpoint: { model: 'model' },
    });
  });
  it('requires one original and projected contribution and its unchanged prefix', () => {
    const extra = [...original, block];
    for (const candidate of [
      derive({ committed: extra }),
      derive({ sent: extra }),
      derive({ sent: [base, twin, block] }),
      derive({ sent: [{ ...base, rawContent: 'Different' }, block, twin] }),
      derive({ clash: true }),
      derive({
        sent: [
          base,
          { source: 'instructions', sourceId: 'uncacheable', rawContent: 'never' },
          block,
        ],
        committed: [
          base,
          { source: 'instructions', sourceId: 'uncacheable', rawContent: 'never' },
          block,
        ],
      }),
    ]) {
      expect(candidate.filter((m) => m.turnCheckpoint)).toHaveLength(0);
      expect(candidate).toHaveLength(2);
    }
  });
  it('retains ordinary markers for nonparticipating breakpoint and automatic strategies, overrides and replay', () => {
    for (const candidate of [
      derive({ caching: { mode: 'breakpoints', reportsUsage: true, maxBreakpoints: 4 } }),
      derive({ caching: { mode: 'automatic', reportsUsage: true } }),
      derive({ override: true }),
      derive({
        replay: { history: [], wire: [], historyPositions: [], additions: [], frozenBefore: 0 },
      }),
    ]) {
      expect(candidate).toEqual([{ ...marks[0], prefixChars: base.rawContent.length }, marks[1]]);
    }
  });
});
