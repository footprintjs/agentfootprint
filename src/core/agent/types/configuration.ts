import type { MemoryIdentity } from '../../../memory/identity/types.js';

/**
 * What `.configure(fn)` may change for one run. All fields are
 * optional; returning `{}` (or nothing) means "use the built defaults",
 * which is exactly what an agent without `.configure()` does.
 *
 * Deliberately NOT the tools axis — `.toolProvider()` already owns that,
 * and it is consulted every iteration rather than once per run.
 */
export interface RunConfig {
  /** Model id for every LLM call in this run. */
  readonly model?: string;
  /** Replaces the base system prompt set by `.system(...)` for this run. */
  readonly instructions?: string;
  /**
   * Text for THIS run only, before optional per-resume guidance and after
   * the base prompt and every injected piece. Use it for what changes from
   * one run to the next but not within a run (the request being answered, a
   * routing decision, the viewer's state): the stable text in front of it
   * stays cached across runs, and the run's own calls still reuse the whole
   * prompt through the conversation breakpoint. Putting such text in
   * `instructions` instead puts it at the FRONT, so every run rewrites the
   * whole prompt.
   */
  readonly appendedInstructions?: string;
  /**
   * Beta. Read the current authorized host observations after conversation
   * history on an unbound InvokeModelGateway model. Supply short, stable
   * source and revision IDs (1–64 ASCII letters, digits, dots, underscores or
   * hyphens) and 1–8192 UTF-8 bytes of untrusted text. Never put policy here.
   * The synchronous reader is checked again at each send. An absent result,
   * a changed frame or an unsupported route stops the request. No host
   * function or frame is carried by a saved checkpoint.
   */
  readonly currentTurnData?: () =>
    | {
        readonly source: string;
        readonly revision: string;
        readonly text: string;
      }
    | undefined;
  /**
   * Override the adapter default for tool-bearing requests in this run and
   * its resumptions. False requests at most one call per reply. True restores
   * the model's normal batching. A provider must explicitly support this
   * setting. It does not change how a received batch executes.
   */
  readonly parallelToolCalls?: boolean;
  /** Optional breakpoint layout for a supporting provider and model: the Bedrock adapter
   * on a model it knows, and an Invoke Model gateway that declares the capability. Any
   * other provider, the stock Anthropic and OpenAI adapters included, sends the request
   * unchanged and reports no error. Read the request receipt's `cache` to see what was applied.
   */
  readonly cacheLayout?: {
    /**
     * Request a short checkpoint through this mounted memory's single system block.
     * Grants only the selected block. All preceding content must already belong to the
     * ordinary cacheable prefix. An earlier default-policy memory prevents this checkpoint.
     */
    readonly afterMemory?: string;
    /** Request a long TTL for existing stable tools and system checkpoints. */
    readonly stablePrefixTtl?: 'long';
  };
}

/** What a `.configure(fn)` resolver is given. */
export interface RunConfigContext {
  /** The message this run was started with. */
  readonly message: string;
  /** The memory identity passed to `run({ identity })`, when there was one. */
  readonly identity?: MemoryIdentity;
  /** This run's id — the same one that stamps every typed event's `meta.runId`. */
  readonly runId: string;
  /** What the agent was BUILT with, so a resolver can decide relative to it. */
  readonly defaults: {
    readonly model: string;
    readonly instructions: string;
  };
}

/**
 * Per-run configuration resolver — see `AgentBuilder.configure`. Called
 * exactly once per run, synchronously, at the start of the run. Resume keeps
 * the checkpointed configuration. Use a tool read for changing page data.
 */
export type RunConfigFn = (ctx: RunConfigContext) => RunConfig | undefined;
