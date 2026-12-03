/** The six values Route's dispatch test reads — nothing else decides it. */
export interface DispatchValues {
  /** How many tool calls the model asked for in this batch. */
  readonly callCount: number;
  readonly iteration: number;
  readonly maxIterations: number;
  readonly costBudgetHit?: boolean;
  readonly costBudgetOnExceed?: 'warn' | 'halt';
  /**
   * The run's tools are off: the evidence gate asked for its revision under
   * an enforcing answer validation (`AgentState.toolsOffAfterRevision`). The
   * call was served no tools, so a tool call it returns anyway never runs.
   */
  readonly toolsOff?: boolean;
}

/**
 * THE dispatch test — `'tool-calls'` exactly when the model asked for calls,
 * the run is not out of iterations, and no halting cost budget fired. One
 * exported pure predicate, asked by every Route decider (through
 * `decideBranch`) AND by the inputs layer (`honesty/mounts.ts`), which runs in
 * its own isolated scope just before Route and must never ask the person about
 * a batch Route then sends to the final branch.
 *
 * @example
 * ```ts
 * willDispatch({ callCount: 2, iteration: 3, maxIterations: 10 }); // true
 * willDispatch({ callCount: 2, iteration: 10, maxIterations: 10 }); // false — out of iterations
 * ```
 */
export function willDispatch(v: DispatchValues): boolean {
  // A halting `costBudget` stops the loop HERE, at the same boundary
  // maxIterations uses (8.14.0). Never mid-call: the call that crossed the
  // budget has already completed, been billed and been recorded — this only
  // decides that there will not be another one.
  const costHalt = v.costBudgetHit === true && v.costBudgetOnExceed === 'halt';
  const outOfIterations = v.iteration >= v.maxIterations;
  return v.callCount > 0 && !outOfIterations && !costHalt && v.toolsOff !== true;
}
