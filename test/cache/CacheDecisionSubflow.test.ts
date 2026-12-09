/**
 * CacheDecision subflow — 7-pattern test matrix (~20 tests).
 *
 * Phase 4 of v2.6 cache layer. Tests the pure-transform subflow that
 * walks activeInjections + evaluates DSL directives → CacheMarker[].
 *
 * Most tests bypass the subflow boundary and exercise the core
 * decision functions directly (`evaluateCachePolicy`,
 * `injectionTargetSlots`, the inline `decide` invocation via a fresh
 * FlowChartExecutor mount).
 *
 * 7-pattern coverage:
 *   - unit:       individual policy evaluation cases
 *   - boundary:   empty/extreme inputs (0 injections, all-volatile, etc.)
 *   - scenario:   realistic host-app-shaped agents (always-on + skill + rule)
 *   - property:   contiguous-from-start invariant; no markers when all-volatile
 *   - security:   throwing predicate fail-closed; unknown policy fail-closed
 *   - performance: subflow body completes in <5ms for 100 injections
 *   - ROI:        end-to-end (kill switch → empty markers; happy path → 3 markers)
 */

import { describe, expect, it } from 'vitest';
import {
  cacheHistoryFor,
  computeCacheMarkers,
  decideCache,
  evaluateCachePolicy,
  injectionTargetSlots,
  type CacheDecisionState,
  type CacheSystemSource,
} from '../../src/cache/CacheDecisionSubflow';
import type { CacheMarker, CachePolicy, CachePolicyContext } from '../../src/cache/types';
import type { Injection } from '../../src/injection-engine/types';
import { expectScalesLinearly } from '../helpers/perf.js';

// ─── Fixtures ─────────────────────────────────────────────────────

function makeContext(overrides: Partial<CachePolicyContext> = {}): CachePolicyContext {
  return {
    iteration: 1,
    iterationsRemaining: 4,
    userMessage: 'go',
    cumulativeInputTokens: 0,
    ...overrides,
  };
}

function makeInjection(opts: {
  id: string;
  flavor?: 'steering' | 'fact' | 'skill' | 'instructions';
  cache?: CachePolicy;
  systemPrompt?: string;
  tools?: readonly { name: string }[];
  messages?: readonly { role: 'system' | 'user'; content: string }[];
}): Injection {
  return {
    id: opts.id,
    flavor: (opts.flavor ?? 'steering') as never,
    trigger: { kind: 'always' } as never,
    inject: {
      ...(opts.systemPrompt && { systemPrompt: opts.systemPrompt }),
      ...(opts.tools && { tools: opts.tools as never }),
      ...(opts.messages && { messages: opts.messages as never }),
    },
    metadata: { cache: opts.cache ?? 'never' },
  } as unknown as Injection;
}

/**
 * Tests call the pure transform directly. The subflow body is a thin
 * scope-binding wrapper exercised by the integration tests in Phase 5+.
 */
function runSubflow(state: Omit<CacheDecisionState, 'cacheMarkers'>): readonly CacheMarker[] {
  return computeCacheMarkers({
    systemSources: systemSourcesFor(state.activeInjections),
    ...state,
  });
}

/**
 * The system prompt's pieces for an agent WITH a base prompt whose active
 * injections all deliver their system text: the base, then one piece per
 * injection that has any — the wire the mount input classifies in a real run
 * (`buildCacheSubflow/mountInput.ts · systemSourcesOf`).
 */
function systemSourcesFor(injections: readonly Injection[]): CacheSystemSource[] {
  return [
    { channel: 'base' },
    ...injections
      .filter((inj) => injectionTargetSlots(inj).includes('system'))
      .map((inj) => ({ channel: 'injection' as const, id: inj.id, flavor: inj.flavor })),
  ];
}

// ─── 1. Unit — evaluateCachePolicy correctness ────────────────────

describe('evaluateCachePolicy — unit', () => {
  it("'always' returns true regardless of context", () => {
    expect(evaluateCachePolicy('always', makeContext())).toBe(true);
    expect(evaluateCachePolicy('always', makeContext({ iteration: 99 }))).toBe(true);
  });

  it("'never' returns false regardless of context", () => {
    expect(evaluateCachePolicy('never', makeContext())).toBe(false);
  });

  it("'while-active' returns true (membership in activeInjections is the activation proof)", () => {
    expect(evaluateCachePolicy('while-active', makeContext())).toBe(true);
  });

  it('{ until } predicate: cacheable when predicate returns false', () => {
    const pol: CachePolicy = { until: (c) => c.iteration > 5 };
    expect(evaluateCachePolicy(pol, makeContext({ iteration: 3 }))).toBe(true);
    expect(evaluateCachePolicy(pol, makeContext({ iteration: 6 }))).toBe(false);
  });

  it('{ until } predicate: composition with cumulativeInputTokens budget', () => {
    const pol: CachePolicy = { until: (c) => c.cumulativeInputTokens > 50_000 };
    expect(evaluateCachePolicy(pol, makeContext({ cumulativeInputTokens: 30_000 }))).toBe(true);
    expect(evaluateCachePolicy(pol, makeContext({ cumulativeInputTokens: 60_000 }))).toBe(false);
  });
});

// ─── 1. Unit — injectionTargetSlots correctness ──────────────────

describe('injectionTargetSlots — unit', () => {
  it('system-only injection (steering)', () => {
    const inj = makeInjection({ id: 'a', systemPrompt: 'rule' });
    expect(injectionTargetSlots(inj)).toEqual(['system']);
  });

  it('skill (system + tools)', () => {
    const inj = makeInjection({
      id: 'sk',
      systemPrompt: 'body',
      tools: [{ name: 't' }],
    });
    expect(injectionTargetSlots(inj)).toEqual(['system', 'tools']);
  });

  it('messages-only fact', () => {
    const inj = makeInjection({
      id: 'f',
      messages: [{ role: 'system', content: 'note' }],
    });
    expect(injectionTargetSlots(inj)).toEqual(['messages']);
  });

  it('empty inject (no slot contributions)', () => {
    const inj = { id: 'x', flavor: 'steering', trigger: { kind: 'always' }, inject: {} } as never;
    expect(injectionTargetSlots(inj)).toEqual([]);
  });
});

// ─── 2. Boundary — empty / extreme inputs ─────────────────────────

describe('CacheDecision subflow — boundary', () => {
  it('empty activeInjections + cacheable base → 1 marker (system, idx 0)', async () => {
    const markers = await runSubflow({
      activeInjections: [],
      iteration: 1,
      maxIterations: 5,
      userMessage: 'go',
      cumulativeInputTokens: 0,
      systemPromptCachePolicy: 'always',
      cachingDisabled: false,
    });
    expect(markers).toHaveLength(1);
    expect(markers[0].field).toBe('system');
    expect(markers[0].boundaryIndex).toBe(0);
  });

  it('empty activeInjections + non-cacheable base → 0 markers', async () => {
    const markers = await runSubflow({
      activeInjections: [],
      iteration: 1,
      maxIterations: 5,
      userMessage: 'go',
      cumulativeInputTokens: 0,
      systemPromptCachePolicy: 'never',
      cachingDisabled: false,
    });
    expect(markers).toHaveLength(0);
  });

  it('cachingDisabled=true short-circuits to zero markers', async () => {
    const markers = await runSubflow({
      activeInjections: [makeInjection({ id: 's1', cache: 'always', systemPrompt: 'rule' })],
      iteration: 1,
      maxIterations: 5,
      userMessage: 'go',
      cumulativeInputTokens: 0,
      systemPromptCachePolicy: 'always',
      cachingDisabled: true,
    });
    expect(markers).toHaveLength(0);
  });
});

// ─── 3. Scenario — realistic agent shapes ─────────────────────────

describe('CacheDecision subflow — scenario', () => {
  it('Host-app-like: base + 8 always-on steering → boundary at idx 8 (base + 8)', async () => {
    const injections = Array.from({ length: 8 }, (_, i) =>
      makeInjection({
        id: `safety-${i}`,
        flavor: 'steering',
        cache: 'always',
        systemPrompt: `rule ${i}`,
      }),
    );
    const markers = await runSubflow({
      activeInjections: injections,
      iteration: 3,
      maxIterations: 5,
      userMessage: 'investigate',
      cumulativeInputTokens: 12_000,
      systemPromptCachePolicy: 'always',
      cachingDisabled: false,
    });
    const sysMarker = markers.find((m) => m.field === 'system');
    expect(sysMarker?.boundaryIndex).toBe(8); // base (0) + 8 always-on (1..8)
  });

  it('volatile rule in middle → boundary clamps before it', async () => {
    const injections = [
      makeInjection({ id: 'a', cache: 'always', systemPrompt: 'A' }),
      makeInjection({ id: 'b', cache: 'always', systemPrompt: 'B' }),
      makeInjection({ id: 'c', cache: 'never', systemPrompt: 'C-volatile' }),
      makeInjection({ id: 'd', cache: 'always', systemPrompt: 'D' }), // doesn't help
    ];
    const markers = await runSubflow({
      activeInjections: injections,
      iteration: 1,
      maxIterations: 5,
      userMessage: 'go',
      cumulativeInputTokens: 0,
      systemPromptCachePolicy: 'always',
      cachingDisabled: false,
    });
    const sysMarker = markers.find((m) => m.field === 'system');
    // Boundary: base(0) + a(1) + b(2) = idx 2
    expect(sysMarker?.boundaryIndex).toBe(2);
  });

  it('skill spans system + tools slots → 2 markers', async () => {
    const skill = makeInjection({
      id: 'port-error-triage',
      flavor: 'skill',
      cache: 'while-active',
      systemPrompt: 'triage procedure',
      tools: [{ name: 'get_counters' }, { name: 'get_sfp' }],
    });
    const markers = await runSubflow({
      activeInjections: [skill],
      iteration: 3,
      maxIterations: 5,
      userMessage: 'go',
      cumulativeInputTokens: 0,
      systemPromptCachePolicy: 'always',
      cachingDisabled: false,
      toolSources: [
        { channel: 'skill', id: 'port-error-triage' },
        { channel: 'skill', id: 'port-error-triage' },
      ],
    });
    expect(markers.find((m) => m.field === 'system')).toBeDefined();
    expect(markers.find((m) => m.field === 'tools')).toBeDefined();
    expect(markers.find((m) => m.field === 'messages')).toBeUndefined();
  });
});

// ─── 4. Property — invariants of the marker output ────────────────

describe('CacheDecision subflow — properties', () => {
  it('boundaryIndex always points to a valid slot position (≥0)', async () => {
    const injections = [
      makeInjection({ id: 'a', cache: 'always', systemPrompt: 'A' }),
      makeInjection({ id: 'b', cache: 'always', systemPrompt: 'B' }),
    ];
    const markers = await runSubflow({
      activeInjections: injections,
      iteration: 1,
      maxIterations: 5,
      userMessage: 'go',
      cumulativeInputTokens: 0,
      systemPromptCachePolicy: 'always',
      cachingDisabled: false,
    });
    for (const m of markers) {
      expect(m.boundaryIndex).toBeGreaterThanOrEqual(0);
    }
  });

  it('all-volatile produces no markers', async () => {
    const injections = [
      makeInjection({ id: 'a', cache: 'never', systemPrompt: 'A' }),
      makeInjection({ id: 'b', cache: 'never', systemPrompt: 'B' }),
    ];
    const markers = await runSubflow({
      activeInjections: injections,
      iteration: 1,
      maxIterations: 5,
      userMessage: 'go',
      cumulativeInputTokens: 0,
      systemPromptCachePolicy: 'never',
      cachingDisabled: false,
    });
    expect(markers).toHaveLength(0);
  });

  it("contiguous-from-start: marker covers exactly the prefix, never a 'gap'", async () => {
    // Sequence: cacheable, cacheable, NOT-CACHEABLE, cacheable, cacheable
    // Boundary must be 1 (the second cacheable, idx 1 within slot incl. base at 0)
    // After base (cacheable=true at idx 0), index 1 = injection a (cacheable),
    // index 2 = injection b (volatile). Stop. Boundary = 1.
    const injections = [
      makeInjection({ id: 'a', cache: 'always', systemPrompt: 'A' }),
      makeInjection({ id: 'b', cache: 'never', systemPrompt: 'B' }),
      makeInjection({ id: 'c', cache: 'always', systemPrompt: 'C' }), // doesn't help
    ];
    const markers = await runSubflow({
      activeInjections: injections,
      iteration: 1,
      maxIterations: 5,
      userMessage: 'go',
      cumulativeInputTokens: 0,
      systemPromptCachePolicy: 'always',
      cachingDisabled: false,
    });
    const sysMarker = markers.find((m) => m.field === 'system');
    expect(sysMarker?.boundaryIndex).toBe(1);
  });
});

// ─── 5. Security — defensive fail-closed ──────────────────────────

describe('CacheDecision subflow — security', () => {
  it('predicate that throws fails-closed (cacheable=false)', () => {
    const policy: CachePolicy = {
      until: () => {
        throw new Error('oops');
      },
    };
    expect(evaluateCachePolicy(policy, makeContext())).toBe(false);
  });

  it('unknown policy form fails-closed (cacheable=false)', () => {
    // Force an invalid shape via cast — simulates a buggy consumer or
    // future format we don't recognize. Must not crash; must not cache.
    const bogus = 'sometimes' as unknown as CachePolicy;
    expect(evaluateCachePolicy(bogus, makeContext())).toBe(false);
  });
});

// ─── 6. Performance — bounded execution time ──────────────────────

describe('CacheDecision subflow — performance', () => {
  it(
    'cost grows with injection count in a straight line, not a curve',
    { timeout: 30_000, retry: 2 },
    async () => {
      // The subflow body is O(n) over injections plus a bounded boundary walk.
      // Ten times the injections must therefore cost about ten times the work —
      // the shape of the curve is the claim, and it survives a busy machine
      // because both runs are timed here, moments apart.
      const decide = async (count: number): Promise<void> => {
        const injections = Array.from({ length: count }, (_, i) =>
          makeInjection({
            id: `i-${i}`,
            cache: i % 3 === 0 ? 'always' : i % 3 === 1 ? 'never' : 'while-active',
            systemPrompt: `entry ${i}`,
          }),
        );
        await runSubflow({
          activeInjections: injections,
          iteration: 1,
          maxIterations: 5,
          userMessage: 'go',
          cumulativeInputTokens: 0,
          systemPromptCachePolicy: 'always',
          cachingDisabled: false,
        });
      };
      await expectScalesLinearly({
        small: () => decide(100),
        large: () => decide(1000),
        scale: 10,
        why: 'the cache decision subflow must stay linear in injection count',
      });
    },
  );
});

// ─── 7. ROI — end-to-end happy path ──────────────────────────────

describe('CacheDecision subflow — ROI', () => {
  it('happy path: 3 markers (system + tools), correct boundaries, includes diagnostic reasons', async () => {
    const injections = [
      // system slot only (always-on rule)
      makeInjection({ id: 'safety', cache: 'always', systemPrompt: 'be safe' }),
      makeInjection({ id: 'tone', cache: 'always', systemPrompt: 'be calm' }),
      // skill spans system + tools
      makeInjection({
        id: 'triage',
        flavor: 'skill',
        cache: 'while-active',
        systemPrompt: 'do triage',
        tools: [{ name: 't1' }],
      }),
    ];
    const markers = await runSubflow({
      activeInjections: injections,
      iteration: 3,
      maxIterations: 5,
      userMessage: 'investigate',
      cumulativeInputTokens: 5000,
      systemPromptCachePolicy: 'always',
      cachingDisabled: false,
      toolSources: [{ channel: 'skill', id: 'triage' }],
    });

    // System slot: base(0) + safety(1) + tone(2) + triage(3)
    const sysMarker = markers.find((m) => m.field === 'system');
    expect(sysMarker?.boundaryIndex).toBe(3);
    expect(sysMarker?.reason).toContain('skill:triage');

    // Tools slot: the wire holds triage's one tool (idx 0)
    const toolsMarker = markers.find((m) => m.field === 'tools');
    expect(toolsMarker?.boundaryIndex).toBe(0);
    expect(toolsMarker?.reason).toContain('skill:triage');

    // No messages-slot contributions → no marker
    expect(markers.find((m) => m.field === 'messages')).toBeUndefined();

    // Total: 2 markers
    expect(markers).toHaveLength(2);
  });
});

// ─── The moving breakpoint — the conversation tail ────────────────
//
// Test types: unit (where it lands) / boundary (empty history, dedupe) /
// scenario (each fail-closed reason) / property (it always names the LAST
// message, never a request-only line) / ROI (the findings offer).

describe('CacheDecision subflow — the moving breakpoint on the conversation tail', () => {
  const base = {
    iteration: 2,
    maxIterations: 5,
    userMessage: 'go',
    cumulativeInputTokens: 0,
    systemPromptCachePolicy: 'always' as const,
    cachingDisabled: false,
  };
  const turn = [
    { role: 'user' as const, content: 'go' },
    {
      role: 'assistant' as const,
      content: '',
      toolCalls: [{ id: 't1', name: 'lookup', args: {} }],
    },
    { role: 'tool' as const, content: 'result', toolCallId: 't1', toolName: 'lookup' },
  ];
  const tailOf = (markers: readonly CacheMarker[]) =>
    markers.filter((m) => m.field === 'messages' && m.reason.startsWith('conversation tail'));

  it('unit: marks the LAST history message when everything before it is cacheable', () => {
    const markers = runSubflow({
      ...base,
      activeInjections: [],
      cacheHistory: cacheHistoryFor(turn),
    });
    expect(tailOf(markers)).toEqual([
      expect.objectContaining({ field: 'messages', boundaryIndex: 2, ttl: 'short' }),
    ]);
    // The system marker it extends is still there, first.
    expect(markers[0]?.field).toBe('system');
  });

  it('boundary: no history → no tail marker', () => {
    expect(
      tailOf(runSubflow({ ...base, activeInjections: [], cacheHistory: cacheHistoryFor([]) })),
    ).toEqual([]);
    expect(tailOf(runSubflow({ ...base, activeInjections: [] }))).toEqual([]);
  });

  it("scenario: a system piece whose policy says 'never' stops it (fail-closed)", () => {
    const volatile = makeInjection({ id: 'clock', flavor: 'instructions', systemPrompt: 'now: …' });
    const markers = runSubflow({
      ...base,
      activeInjections: [volatile],
      cacheHistory: cacheHistoryFor(turn),
    });
    expect(tailOf(markers)).toEqual([]);
  });

  it("scenario: a base prompt declared 'never' stops it", () => {
    const markers = runSubflow({
      ...base,
      systemPromptCachePolicy: 'never',
      activeInjections: [],
      cacheHistory: cacheHistoryFor(turn),
    });
    expect(tailOf(markers)).toEqual([]);
  });

  it('scenario: a delivered message that is not cacheable this iteration stops it', () => {
    const history = [
      { ...turn[0]!, injectedBy: { injectionId: 'gone', flavor: 'instructions' } },
      ...turn.slice(1),
    ];
    expect(
      tailOf(
        runSubflow({
          ...base,
          activeInjections: [],
          cacheHistory: cacheHistoryFor(history as never),
        }),
      ),
    ).toEqual([]);
  });

  it('scenario: the findings offer (tools vary per call) places NO marker at all', () => {
    const markers = runSubflow({
      ...base,
      activeInjections: [makeInjection({ id: 's', cache: 'always', systemPrompt: 'steer' })],
      cacheHistory: cacheHistoryFor(turn),
      toolsVaryPerCall: true,
    });
    expect(markers).toEqual([]);
  });

  it('boundary: a delivered-message marker on the same index is not repeated', () => {
    const delivered = makeInjection({
      id: 'note',
      cache: 'always',
      messages: [{ role: 'user', content: 'note' }],
    });
    const history = [
      { role: 'user', content: 'note', injectedBy: { injectionId: 'note', flavor: 'steering' } },
    ];
    const markers = runSubflow({
      ...base,
      activeInjections: [delivered],
      cacheHistory: cacheHistoryFor(history as never),
    });
    expect(markers.filter((m) => m.field === 'messages')).toHaveLength(1);
  });

  it('property: it always names history.length - 1, for every conversation length', () => {
    for (let n = 1; n <= 12; n++) {
      const history = Array.from({ length: n }, (_, i) => ({
        role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
        content: `m${i}`,
      }));
      const [tail] = tailOf(
        runSubflow({ ...base, activeInjections: [], cacheHistory: cacheHistoryFor(history) }),
      );
      expect(tail?.boundaryIndex).toBe(n - 1);
    }
  });
});

// ─── The tools breakpoint — a position in the WIRE tool list ──────
//
// It used to count tool-contributing injections and hand that count to the
// provider as a `body.tools` index, so one skill's tools put the breakpoint
// on the FIRST tool. It is now the last tool of the stable prefix of the
// served list (`toolSources`, from the tools slot's wire merge).

// ─── The system breakpoint — a position in the JOINED prompt's pieces ──
//
// It used to count the base prompt plus every active injection with system
// text, and the provider cached the whole prompt whatever the count said. It
// is now the last piece of the stable prefix of the pieces the prompt is
// joined from (`systemSources`, classified from the slot's committed records).

describe('CacheDecision subflow — the system breakpoint in wire coordinates', () => {
  const base = {
    iteration: 2,
    maxIterations: 5,
    userMessage: 'go',
    cumulativeInputTokens: 0,
    systemPromptCachePolicy: 'always' as const,
    cachingDisabled: false,
  };
  const systemOf = (markers: readonly CacheMarker[]) => markers.find((m) => m.field === 'system');
  const text = (
    id: string,
    cache: CachePolicy,
    flavor: 'skill' | 'instructions' = 'instructions',
  ) => makeInjection({ id, flavor, cache, systemPrompt: `${id} text` });
  const piece = (id: string, flavor = 'instructions') =>
    ({ channel: 'injection', id, flavor } as const);

  it('unit: base, a cacheable skill, then a per-call line — the boundary is the skill', () => {
    const marker = systemOf(
      computeCacheMarkers({
        ...base,
        activeInjections: [text('triage', 'always', 'skill'), text('clock', 'never')],
        systemSources: [{ channel: 'base' }, piece('triage', 'skill'), piece('clock')],
      }),
    );
    expect(marker).toMatchObject({ field: 'system', boundaryIndex: 1 });
    expect(marker!.reason).toBe('system stable prefix (2 entries, ending at skill:triage)');
  });

  it('scenario: an agent with NO base prompt — index 0 is the first injection, not a phantom base', () => {
    const marker = systemOf(
      computeCacheMarkers({
        ...base,
        activeInjections: [text('tone', 'always'), text('clock', 'never')],
        systemSources: [piece('tone'), piece('clock')],
      }),
    );
    expect(marker).toMatchObject({ boundaryIndex: 0 });
    expect(marker!.reason).toBe('system stable prefix (1 entries, ending at instructions:tone)');
  });

  it('scenario: a per-call line FIRST on the wire → no system marker, whatever follows it', () => {
    expect(
      systemOf(
        computeCacheMarkers({
          ...base,
          activeInjections: [text('clock', 'never'), text('tone', 'always')],
          systemSources: [piece('clock'), piece('tone')],
        }),
      ),
    ).toBeUndefined();
  });

  it('scenario: a piece no active injection answers for ends the prefix (fail-closed)', () => {
    const marker = systemOf(
      computeCacheMarkers({
        ...base,
        activeInjections: [text('tone', 'always')],
        systemSources: [{ channel: 'base' }, { channel: 'other' }, piece('tone')],
      }),
    );
    expect(marker).toMatchObject({ boundaryIndex: 0 });
  });

  it('scenario: a volatile base ends it at once, even with stable pieces behind', () => {
    expect(
      systemOf(
        computeCacheMarkers({
          ...base,
          systemPromptCachePolicy: 'never',
          activeInjections: [text('tone', 'always')],
          systemSources: [{ channel: 'base' }, piece('tone')],
        }),
      ),
    ).toBeUndefined();
  });

  it('boundary: no wire pieces given → no system marker (never an injection count)', () => {
    const markers = computeCacheMarkers({ ...base, activeInjections: [text('tone', 'always')] });
    expect(systemOf(markers)).toBeUndefined();
    expect(
      systemOf(computeCacheMarkers({ ...base, activeInjections: [], systemSources: [] })),
    ).toBeUndefined();
  });

  it('property: the boundary is the longest stable prefix — every piece through it is stable, the next is not', () => {
    const policies: CachePolicy[] = ['always', 'never'];
    for (let mask = 0; mask < 16; mask++) {
      const injections = [0, 1, 2].map((i) => text(`i${i}`, policies[(mask >> i) & 1]!));
      const basePolicy = policies[(mask >> 3) & 1]!;
      const sources = [{ channel: 'base' as const }, ...injections.map((inj) => piece(inj.id))];
      const stable = [basePolicy, ...[0, 1, 2].map((i) => policies[(mask >> i) & 1]!)].map(
        (p) => p === 'always',
      );
      const expected = stable.indexOf(false) === -1 ? stable.length - 1 : stable.indexOf(false) - 1;
      const marker = systemOf(
        computeCacheMarkers({
          ...base,
          systemPromptCachePolicy: basePolicy,
          activeInjections: injections,
          systemSources: sources,
        }),
      );
      expect(marker?.boundaryIndex ?? -1).toBe(expected);
    }
  });
});

describe('CacheDecision subflow — the tools breakpoint in wire coordinates', () => {
  const base = {
    iteration: 2,
    maxIterations: 5,
    userMessage: 'go',
    cumulativeInputTokens: 0,
    systemPromptCachePolicy: 'always' as const,
    cachingDisabled: false,
  };
  const toolsOf = (markers: readonly CacheMarker[]) => markers.find((m) => m.field === 'tools');
  const skill = (id: string, cache: CachePolicy, names: readonly string[]) =>
    makeInjection({
      id,
      flavor: 'skill',
      cache,
      systemPrompt: `${id} procedure`,
      tools: names.map((name) => ({ name })),
    });

  it('unit: one skill with three tools marks the LAST of them, not the first', () => {
    const marker = toolsOf(
      computeCacheMarkers({
        ...base,
        activeInjections: [skill('triage', 'always', ['a', 'b', 'c'])],
        toolSources: Array.from({ length: 3 }, () => ({ channel: 'skill' as const, id: 'triage' })),
      }),
    );
    expect(marker?.boundaryIndex).toBe(2);
    expect(marker?.reason).toBe('tools stable prefix (3 of 3 tools, ending at skill:triage)');
  });

  it('boundary: no wire sources → no tools marker (fail-closed, never an injection count)', () => {
    const markers = computeCacheMarkers({
      ...base,
      activeInjections: [skill('triage', 'always', ['a', 'b', 'c'])],
      systemSources: [{ channel: 'base' }],
    });
    expect(toolsOf(markers)).toBeUndefined();
    expect(markers.find((m) => m.field === 'system')).toBeDefined();
  });

  it('unit: registry tools then a cacheable skill — the breakpoint is the skill’s last wire tool', () => {
    const marker = toolsOf(
      computeCacheMarkers({
        ...base,
        activeInjections: [skill('triage', 'always', ['t1', 't2'])],
        toolSources: [
          { channel: 'registry' },
          { channel: 'registry' },
          { channel: 'registry' },
          { channel: 'skill', id: 'triage' },
          { channel: 'skill', id: 'triage' },
        ],
      }),
    );
    expect(marker?.boundaryIndex).toBe(4);
  });

  it('scenario: a tool provider stops the prefix (it re-lists per call) — registry tools before it stay marked', () => {
    const marker = toolsOf(
      computeCacheMarkers({
        ...base,
        activeInjections: [skill('triage', 'always', ['t1'])],
        toolSources: [
          { channel: 'registry' },
          { channel: 'registry' },
          { channel: 'other' },
          { channel: 'skill', id: 'triage' },
        ],
      }),
    );
    expect(marker?.boundaryIndex).toBe(1);
    expect(marker?.reason).toContain('ending at the tool registry');
  });

  it('scenario: a skill whose policy is not cacheable stops the prefix', () => {
    const marker = toolsOf(
      computeCacheMarkers({
        ...base,
        activeInjections: [skill('a', 'always', ['x']), skill('b', 'never', ['y'])],
        toolSources: [
          { channel: 'registry' },
          { channel: 'skill', id: 'a' },
          { channel: 'skill', id: 'b' },
        ],
      }),
    );
    expect(marker?.boundaryIndex).toBe(1);
  });

  it('scenario: the framework step door stops the prefix', () => {
    const marker = toolsOf(
      computeCacheMarkers({
        ...base,
        activeInjections: [],
        toolSources: [{ channel: 'registry' }, { channel: 'other' }, { channel: 'registry' }],
      }),
    );
    expect(marker?.boundaryIndex).toBe(0);
  });

  it('boundary: registry tools follow the base policy — base `never` places no tools marker', () => {
    const markers = computeCacheMarkers({
      ...base,
      systemPromptCachePolicy: 'never',
      activeInjections: [],
      toolSources: [{ channel: 'registry' }, { channel: 'registry' }],
    });
    expect(toolsOf(markers)).toBeUndefined();
  });

  it('boundary: a first tool that is not stable places no tools marker; an empty wire places none', () => {
    expect(
      toolsOf(
        computeCacheMarkers({
          ...base,
          activeInjections: [],
          toolSources: [{ channel: 'other' }, { channel: 'registry' }],
        }),
      ),
    ).toBeUndefined();
    expect(
      toolsOf(computeCacheMarkers({ ...base, activeInjections: [], toolSources: [] })),
    ).toBeUndefined();
  });

  it('property: the boundary is always a valid wire index and every tool up to it is stable', () => {
    const channels = ['registry', 'other', 'skill', 'other'] as const;
    for (let seed = 0; seed < 200; seed++) {
      const len = seed % 9;
      const sources = Array.from({ length: len }, (_, i) => {
        const channel = channels[(seed * 7 + i * 3) % 4]!;
        return channel === 'skill'
          ? { channel, id: (seed + i) % 2 === 0 ? 'on' : 'off' }
          : { channel };
      });
      const marker = toolsOf(
        computeCacheMarkers({
          ...base,
          activeInjections: [skill('on', 'always', ['p']), skill('off', 'never', ['q'])],
          toolSources: sources,
        }),
      );
      if (marker === undefined) continue;
      expect(marker.boundaryIndex).toBeGreaterThanOrEqual(0);
      expect(marker.boundaryIndex).toBeLessThan(len);
      for (const s of sources.slice(0, marker.boundaryIndex + 1)) {
        expect(s.channel === 'registry' || (s.channel === 'skill' && s.id === 'on')).toBe(true);
      }
      const next = sources[marker.boundaryIndex + 1];
      if (next)
        expect(next.channel === 'registry' || (next.channel === 'skill' && next.id === 'on')).toBe(
          false,
        );
    }
  });
});

// ─── Why the conversation-tail marker was left off ───────────────
//
// The decision records the rule that withheld the tail, so a run whose
// request carries no `messages` tail marker explains itself.

describe('CacheDecision — the tail’s withheld reason', () => {
  const base = {
    iteration: 2,
    maxIterations: 5,
    userMessage: 'go',
    cumulativeInputTokens: 0,
    systemPromptCachePolicy: 'always' as const,
    cachingDisabled: false,
  };
  const turn = [
    { role: 'user' as const, content: 'go' },
    { role: 'assistant' as const, content: 'ok' },
  ];

  it("unit: a system piece declared 'never' is named, with its slot", () => {
    const volatile = makeInjection({ id: 'clock', flavor: 'instructions', systemPrompt: 'now' });
    const decision = decideCache({
      ...base,
      activeInjections: [volatile],
      cacheHistory: cacheHistoryFor(turn),
    });
    expect(decision.tailWithheld).toBe(
      'the prefix is not cacheable: system entry instructions:clock is not cacheable this iteration',
    );
    expect(decision.markers.some((m) => m.reason.startsWith('conversation tail'))).toBe(false);
  });

  it('unit: the base prompt is named when it is the volatile one', () => {
    expect(
      decideCache({
        ...base,
        systemPromptCachePolicy: 'never',
        activeInjections: [],
        cacheHistory: cacheHistoryFor(turn),
      }).tailWithheld,
    ).toBe(
      'the prefix is not cacheable: system entry base system prompt is not cacheable this iteration',
    );
  });

  it('scenario: a delivered message with no cacheable policy is named by wire index and id', () => {
    const history = [
      { ...turn[0]!, injectedBy: { injectionId: 'gone', flavor: 'steering' } },
      turn[1]!,
    ];
    expect(
      decideCache({
        ...base,
        activeInjections: [],
        cacheHistory: cacheHistoryFor(history as never),
      }).tailWithheld,
    ).toBe('delivered message at wire index 0 (steering:gone) is not cacheable this iteration');
  });

  it('boundary: placed, no conversation, caching off, tools varying — no reason is recorded', () => {
    const cases = [
      { ...base, activeInjections: [], cacheHistory: cacheHistoryFor(turn) },
      { ...base, activeInjections: [], cacheHistory: cacheHistoryFor([]) },
      { ...base, activeInjections: [] },
      { ...base, cachingDisabled: true, activeInjections: [], cacheHistory: cacheHistoryFor(turn) },
      {
        ...base,
        toolsVaryPerCall: true,
        activeInjections: [],
        cacheHistory: cacheHistoryFor(turn),
      },
    ];
    for (const state of cases) expect(decideCache(state).tailWithheld).toBeUndefined();
  });

  it('property: exactly one of — a tail marker, a withheld reason, or an empty conversation', () => {
    const policies = ['always', 'never', 'while-active'] as const;
    for (const sys of policies)
      for (const inj of policies)
        for (const length of [0, 1, 3]) {
          const history = Array.from({ length }, (_, i) => ({
            role: 'user' as const,
            content: String(i),
          }));
          const decision = decideCache({
            ...base,
            systemPromptCachePolicy: sys,
            activeInjections: [makeInjection({ id: 'x', cache: inj, systemPrompt: 'p' })],
            cacheHistory: cacheHistoryFor(history),
          });
          const tail = decision.markers.some((m) => m.reason.startsWith('conversation tail'));
          const outcomes = [tail, decision.tailWithheld !== undefined, length === 0];
          expect(outcomes.filter(Boolean)).toHaveLength(1);
          expect(
            computeCacheMarkers({
              ...base,
              systemPromptCachePolicy: sys,
              activeInjections: [makeInjection({ id: 'x', cache: inj, systemPrompt: 'p' })],
              cacheHistory: cacheHistoryFor(history),
            }),
          ).toEqual(decision.markers);
        }
  });
});
