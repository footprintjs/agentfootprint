/**
 * defaultPipeline — the 90%-use-case memory preset.
 *
 * Composes Layer 2-3 stages into two flowchart subflows that the wire
 * layer mounts inside the agent's main flowchart:
 *
 *   READ  :  LoadRecent → [Summarize] → [FilterByDecay] → PickByBudget →
 *            FormatDefault
 *   WRITE :  WriteMessages
 *
 * The two bracketed stages are compiled only when their config is present
 * (`summarize`, `decay`) — an absent option means an absent stage, never a
 * stage that runs and does nothing.
 *
 * Why this particular composition?
 *   - Load-then-pick-then-format matches the cognitive sequence:
 *     retrieve candidates, choose what fits, present it.
 *   - Single-stage write keeps the persistence story simple for Phase 1;
 *     Phase 1.5 adds a second stage (extractFacts) to the write side.
 *
 * This preset is intentionally opinionated. Users who need more
 * control should compose their own FlowChart and pass it to
 * `.memory()` directly — the preset is teaching code, not a
 * one-size-fits-all.
 *
 * **Build once, mount many.** Call `defaultPipeline(config)` at application
 * startup (or whenever the config changes). The returned `{read, write}`
 * are immutable compiled FlowChart objects safe to share across many
 * agent builds and many `.run()` calls. Rebuilding per-turn is wasteful —
 * the stages capture their config at build time and don't read it later.
 *
 * Most consumers should use `defineMemory({ type: MEMORY_TYPES.EPISODIC,
 * strategy: { kind: MEMORY_STRATEGIES.WINDOW, ... }, store })` instead
 * of calling `defaultPipeline()` directly — the factory dispatches
 * onto this pipeline under the hood. Use `defaultPipeline()` directly
 * only when composing memory subflows into a non-Agent flowchart via
 * `mountMemoryRead`/`mountMemoryWrite`.
 *
 * @example Direct usage (low-level — custom flowchart composition):
 * ```ts
 * import { defaultPipeline, mountMemoryRead, InMemoryStore } from 'agentfootprint/memory';
 * import { flowChart } from 'footprintjs';
 *
 * const pipeline = defaultPipeline({
 *   store: new InMemoryStore(),
 *   loadCount: 20,
 *   reserveTokens: 512,
 * });
 *
 * let builder = flowChart('Seed', seedFn, 'seed');
 * builder = mountMemoryRead(builder, { pipeline });
 * // ... continue building your custom flowchart
 * ```
 */
import type { RetrievalRecording } from '../retrieval/types.js';
import { flowChart } from 'footprintjs';

import type { LoadRecentConfig } from '../stages/loadRecent.js';
import type { FilterByDecayConfig } from '../stages/filterByDecay.js';
import type { SummarizeConfig } from '../stages/summarize.js';
import type { PickByBudgetConfig } from '../stages/pickByBudget.js';
import type { FormatDefaultConfig } from '../stages/formatDefault.js';
import { writeMessages, type WriteMessagesConfig } from '../stages/writeMessages.js';
import type { MemoryState } from '../stages/index.js';
import type { MemoryStore } from '../store/index.js';
import type { MemoryPipeline } from './types.js';
import { buildDefaultMemoryRead } from './default/read.js';

export interface DefaultPipelineConfig {
  readonly recording?: RetrievalRecording;
  /** Host-only declaration from the settled turn's native write scope. */
  readonly turnFacts?: WriteMessagesConfig['turnFacts'];
  /** The store both subflows share. */
  readonly store: MemoryStore;

  /** How many recent entries to load per turn. Default 20 (see loadRecent). */
  readonly loadCount?: number;

  /**
   * Token reserve for prompt headers / new user message / safety margin.
   * Default 256.
   */
  readonly reserveTokens?: number;

  /** Minimum memory-token budget before the picker skips injection. Default 100. */
  readonly minimumTokens?: number;

  /**
   * Hard cap on entries selected per turn, independent of tokens. Helps
   * with "lost-in-the-middle" degradation. Default: no cap.
   */
  readonly maxEntries?: number;

  /**
   * Optional tier constraint — e.g. `['hot']` to read only entries
   * marked `hot` by the write side. Combines with `loadCount` (cap
   * AFTER filter).
   */
  readonly tiers?: ReadonlyArray<'hot' | 'warm' | 'cold'>;

  /**
   * Optional tier written entries are tagged with. Matches the `tiers`
   * read filter when both sides want to coordinate tier policy.
   */
  readonly writeTier?: 'hot' | 'warm' | 'cold';

  /**
   * Optional write-side TTL in milliseconds from `now`. Every written
   * entry expires this long after storage. Useful for compliance
   * retention windows.
   */
  readonly writeTtlMs?: number;

  /**
   * Let old entries fade (9.5.0). When present, a `FilterByDecay` stage is
   * composed between the load and the picker: every loaded entry is scored
   * by AGE against `halfLifeMs` and dropped below `minScore`, so a
   * long-running conversation stops rehearsing last month.
   *
   * Absent — the historical behaviour — means no decay stage is compiled at
   * all, not a decay stage that keeps everything. What is not in the chart
   * cannot cost anything or appear in the narrative.
   *
   * `defineMemory({ strategy: { kind: MEMORY_STRATEGIES.DECAY, halfLifeMs } })`
   * is the door most consumers use; this is the same thing, spelled at the
   * pipeline level so it composes with `loadCount` / the budget knobs.
   */
  readonly decay?: FilterByDecayConfig;

  /**
   * Compress what falls out of the verbatim tail (9.14.0). When present, a
   * `Summarize` stage is composed directly after the load: the oldest loaded
   * entries become ONE summary entry written back to this same store, and
   * recall becomes `[summary, ...recent verbatim]`.
   *
   * The stage's `store` and `ttlMs` are filled from THIS config — the summary
   * lands in the same namespace as the turns it stands for, and under the same
   * retention window, because a summary that outlived the messages it
   * compressed is the leak `writeTtlMs` exists to prevent.
   *
   * Absent — the historical behaviour — means no summarize stage is compiled
   * at all, not a summarize stage that never fires. What is not in the chart
   * cannot cost anything or appear in the narrative.
   *
   * `defineMemory({ strategy: { kind: MEMORY_STRATEGIES.SUMMARIZE, recent,
   * llm, model } })` is the door most consumers use; this is the same thing,
   * spelled at the pipeline level so it composes with `loadCount` and the
   * budget knobs.
   */
  readonly summarize?: Omit<SummarizeConfig, 'store' | 'ttlMs'>;

  /**
   * Override for the formatter's header text. Omit to use the default
   * "Relevant context from prior conversations..." phrasing.
   */
  readonly formatHeader?: string;

  /** Override for the formatter's footer text. Default: empty. */
  readonly formatFooter?: string;
}

/**
 * Build the default read + write pipelines sharing a single store.
 * Returns two FlowChart subflows ready to be mounted by the wire layer.
 */
export function defaultPipeline(config: DefaultPipelineConfig): MemoryPipeline {
  // Explicit per-stage config construction — keeps each stage's defaults
  // visible in the preset source (which doubles as teaching code).
  const loadConfig: LoadRecentConfig = {
    store: config.store,
    ...(config.loadCount !== undefined && { count: config.loadCount }),
    ...(config.tiers && { tiers: config.tiers }),
  };
  const pickConfig: PickByBudgetConfig = {
    ...(config.reserveTokens !== undefined && { reserveTokens: config.reserveTokens }),
    ...(config.minimumTokens !== undefined && { minimumTokens: config.minimumTokens }),
    ...(config.maxEntries !== undefined && { maxEntries: config.maxEntries }),
  };
  const formatConfig: FormatDefaultConfig = {
    ...(config.recording !== undefined && { recording: config.recording }),
    ...(config.formatHeader !== undefined && { header: config.formatHeader }),
    ...(config.formatFooter !== undefined && { footer: config.formatFooter }),
  };
  const writeConfig: WriteMessagesConfig = {
    store: config.store,
    ...(config.turnFacts !== undefined && { turnFacts: config.turnFacts }),
    ...(config.writeTier && { tier: config.writeTier }),
    ...(config.writeTtlMs !== undefined && { ttlMs: config.writeTtlMs }),
  };

  const read = buildDefaultMemoryRead(config, loadConfig, pickConfig, formatConfig);

  const write = flowChart<MemoryState>(
    'WriteMessages',
    writeMessages(writeConfig),
    'write-messages',
    { description: 'Persist new turn messages to storage' },
  ).build();

  return { read, write };
}
