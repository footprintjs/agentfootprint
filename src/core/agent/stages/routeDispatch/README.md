**Walker** — the shared ReAct dispatch eligibility rule.

# Route dispatch

`willDispatch.ts` owns the plain-value predicate used by the flat and grouped
Route deciders and the Inputs layer before it declares a tool batch. Both callers
use the same call-count, iteration, budget, and tools-off decision.

`branch.ts` reads the turn limits in their original order and uses that predicate
to choose the base branch, rationale and early stop. The Route stage still owns
evidence, revision and settlement. Neither helper invokes a tool.
