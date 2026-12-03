**Walker** — the shared ReAct dispatch eligibility rule.

# Route dispatch

`willDispatch.ts` owns the plain-value predicate used by the flat and grouped
Route deciders and the Inputs layer before it declares a tool batch. Both callers
use the same call-count, iteration, budget, and tools-off decision.

This is a Step 1 move from `../route.ts`. The Route stage retains scope reads,
rationale, branch selection, evidence, and settlement. The Inputs layer still
owns argument declaration. The predicate does not invoke tools.
