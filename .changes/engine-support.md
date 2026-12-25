---
type: changed
---
**AgentFootprint now accepts FootPrintJS 16 and 17.** Applications on 14.11 or 15 can stay there. If you write your own sub-flow mappers, keep them synchronous and return values the engine can store. From FootPrintJS 16 on, a failed output mapper is a failed step: a linear run rejects, while a best-effort fork keeps the failure in its branch.

What changes when you move to FootPrintJS 17: a branch that fails after a person's answer was accepted is a failed branch, as it is in a run that never paused. A `Parallel` with `.mergeOutcomesWithFn()` then goes on and hands the merge `{ ok: false, error }`, where `resume()` used to reject. Mark a branch `{ required: true }` if the run must not go on without it.

What stays the same on FootPrintJS 17: an answer that is not accepted never closes the question. An approval for another request, a decision for the wrong call, an answer with a missing value, or a decision store or tool catalog that cannot be reached: `resume()` rejects with the same typed error as before, wherever the agent is mounted, and the same checkpoint can be answered again.
