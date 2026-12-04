/** Options for one {@link ToolDispatch.call}. */
export interface ToolDispatchCallOptions {
  /**
   * Resolve declared artifact references for this call under an explicit host
   * enrollment through agentfootprint/hosting. Ineligible calls refuse before
   * issuing an artifact read.
   */
  readonly resolveWants?: true;
  /** Abort signal for the inner call. Defaults to the outer call's own. */
  readonly signal?: AbortSignal;
  /**
   * Declare an inner ABSENCE survivable (9.76.0). By default a dispatch
   * consumer that composes answers (runbookAsTool) propagates an inner
   * `absent()` as its own answer — "the inventory found nothing" IS the
   * runbook's result, and pretending to a verdict over it would be the
   * confident-partial-answer failure. Pass `true` when the caller can carry
   * on without this source and will state the gap itself (usually as a
   * coverage entry). The raw dispatch delivered on `ctx.tools` returns every
   * result untouched either way — the propagation policy belongs to the
   * consumer that wraps it.
   */
  readonly allowAbsent?: boolean;
}

/**
 * The run's own tool dispatch, delivered at execute time as `ctx.tools`
 * (9.76.0) — how one tool's body calls ANOTHER registered tool through the
 * same map the model dispatches by, instead of importing its module and
 * building a second query stack.
 *
 * What it sees: the agent's static catalog (`.tool()` registrations plus
 * skill-carried tools) — the same dispatch map the tool-calls handler uses.
 * Tools delivered by a `ToolProvider` are NOT visible (there is no build-time
 * list), a stated caveat, not an accident.
 *
 * What an inner call passes, in a model call's order, on ONE copy of `args`
 * taken when it is made: the agent's `permissionChecker` (its `sequence` holds
 * the earlier inner calls that ran; a `halt` ends the run once the outer call
 * settles) and before-tool middleware, under its derived `toolCallId`
 * (`<outer>#inner-<n>`); what they refuse for a model call they refuse here, by
 * name. It inherits the outer call's facts with `hasArtifacts: false`.
 * Credentials fail closed without an inner approval. A handle used after
 * its outer tool settles refuses. Calls during the open stage leave an
 * `innerToolCalls` row. After commit, refusals reach the caller without a row.
 */
export interface ToolDispatch {
  /** Is this name in the dispatch map? Provider-delivered tools answer false. */
  has(name: string): boolean;
  /** Run a registered tool; its result comes back exactly as returned (an absence as the absence). */
  call(name: string, args: unknown, opts?: ToolDispatchCallOptions): Promise<unknown>;
}
