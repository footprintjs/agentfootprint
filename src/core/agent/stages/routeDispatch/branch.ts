import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../types.js';
import type { FixedRouteRationale } from '../../../../events/payloads.js';
import { willDispatch } from './willDispatch.js';

/** The fixed `route_decided` rationales — typed, so a redacted record keeps
 *  them as the library's own words (`events/payloads.ts` · `FixedRouteRationale`). */
const NO_TOOL_CALLS: FixedRouteRationale = 'LLM produced no tool calls — final answer';
const FORCED_BY_ITERATIONS: FixedRouteRationale = 'maxIterations reached — forcing final';
const FORCED_BY_COST: FixedRouteRationale = 'costBudget reached (onExceed: halt) — forcing final';
const FORCED_BY_TOOLS_OFF: FixedRouteRationale =
  'tools are off after the evidence revision (answer validation enforces) — forcing final';

/** The base decision, with the sentence that explains it. Split out so the
 *  enforcement-enabled path can decide, then judge, then announce ONCE — an
 *  agent whose answer is about to be re-asked should not have a route event
 *  saying it finished. */
export function decideBranch(
  scope: TypedScope<AgentState>,
  /** The gate's revision turns the tools off (`ResolvedEvidenceGate.toolsOffAfterRevision`);
   *  only then is `toolsOffAfterRevision` read. */
  toolsOffArmed = false,
): {
  chosen: 'tool-calls' | 'final';
  rationale: string;
  /** Set when a LIMIT forced `'final'` while tool calls were still pending. */
  earlyStop?: 'max-iterations' | 'cost-budget';
} {
  const toolCalls = scope.llmLatestToolCalls as readonly { name: string }[];
  const iteration = scope.iteration as number;
  // Read in the order, and under the short-circuit, this decider always read
  // them: `costBudgetOnExceed` only once a budget was hit.
  const costBudgetHit = scope.costBudgetHit;
  const costBudgetOnExceed = costBudgetHit === true ? scope.costBudgetOnExceed : undefined;
  const costHalt = costBudgetHit === true && costBudgetOnExceed === 'halt';
  const maxIterations = scope.maxIterations;
  const outOfIterations = iteration >= maxIterations;
  const toolsOff = toolsOffArmed && scope.toolsOffAfterRevision === true;
  const chosen = willDispatch({
    callCount: toolCalls.length,
    iteration,
    maxIterations,
    ...(costBudgetHit !== undefined && { costBudgetHit }),
    ...(costBudgetOnExceed !== undefined && { costBudgetOnExceed }),
    ...(toolsOff && { toolsOff }),
  })
    ? 'tool-calls'
    : 'final';
  // A limit only CUT SHORT a turn if the model still wanted to do something.
  // A turn that ended because the model was done is not an early stop, however
  // many iterations it spent getting there.
  // 9.56.0 — with ONE addition: a turn that already spent its wrap-up is cut
  // short for every judge downstream, whether or not this last answer still
  // asked for tools. The budget that forced the wrap-up has not come back, and
  // the wrap-up call is the last one this turn buys — a step nudge or an
  // evidence revision here would loop past a limit that already fired. (It
  // does not double-record: `settleWrapUp` sees the latch first and corrects
  // the existing record instead of writing a second one.)
  const earlyStop =
    chosen === 'final' && (toolCalls.length > 0 || scope.wrapUpAsked === true)
      ? outOfIterations
        ? ('max-iterations' as const)
        : costHalt
        ? ('cost-budget' as const)
        : undefined
      : undefined;
  return {
    chosen,
    rationale:
      chosen === 'tool-calls'
        ? `LLM requested ${toolCalls.length} tool call(s)`
        : outOfIterations
        ? FORCED_BY_ITERATIONS
        : costHalt
        ? FORCED_BY_COST
        : toolsOff && toolCalls.length > 0
        ? FORCED_BY_TOOLS_OFF
        : NO_TOOL_CALLS,
    ...(earlyStop !== undefined && { earlyStop }),
  };
}
