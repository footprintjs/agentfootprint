/**
 * Function that produces the system prompt string given runtime scope
 * context. Receives the subflow's $getArgs() payload.
 */
export type SystemPromptFn = (args: SystemPromptSlotArgs) => string | Promise<string>;

/**
 * What the slot's `$getArgs()` carries. `instructions` is present only when
 * the Agent's `.configure()` resolved a per-run system prompt — the mount's
 * inputMapper omits the key entirely otherwise, so an unconfigured agent
 * seeds this subflow with exactly the state it always did.
 */
export interface SystemPromptSlotArgs {
  readonly userMessage?: string;
  readonly iteration?: number;
  readonly instructions?: string;
  /** `RunConfig.appendedInstructions` — appended before any resume guidance. Absent
   *  unless `.configure()` returned it. */
  readonly appendedInstructions?: string;
  /** The current resumed leg’s host guidance, after the run’s configured text. */
  readonly resumeAppendedInstructions?: string;
}

export interface SystemPromptSlotConfig {
  /** Static string OR a function. Empty string → no injection, empty slot. */
  readonly prompt: string | SystemPromptFn;
  /** Budget cap (chars). Default: 4000. Set from the public door as
   *  `contextBudget.systemPrompt` on `AgentOptions` / `LLMCallOptions`. */
  readonly budgetCap?: number;
  /**
   * Where this prompt originated, recorded on the base InjectionRecord
   * (e.g. `"agent.system()"`). A function when the origin depends on the
   * run — an Agent with `.configure()` reports `Agent.configure()` on the
   * runs that actually overrode the prompt and `Agent.system()` on the rest,
   * so the context record names the real author rather than a build-time
   * guess.
   */
  readonly reason?: string | ((args: SystemPromptSlotArgs) => string);
  readonly listedSkillIds?: ReadonlySet<string>;
}

/**
 * Internal subflow state — kept minimal. Convention keys
 * (systemPromptInjections, slotCompositions) are written via $setValue
 * because their keys are dynamic across slots.
 */
export interface SystemPromptSubflowState {
  [k: string]: unknown;
}
