---
type: changed
---
**AgentFootprint now accepts FootPrintJS 17.** Applications on 14.11, 15 or 16 can stay there.

What changes when you move to FootPrintJS 17: a branch that fails after a person's answer was accepted is a failed branch, as it is in a run that never paused. A `Parallel` with `.mergeOutcomesWithFn()` then goes on and hands the merge `{ ok: false, error }`, where `resume()` used to reject. Mark a branch `{ required: true }` if the run must not go on without it. A strict `Parallel` still rejects, but with its own error, which names the branch, and no longer with the branch's error object: code that checks the class or `code` of that error needs a look. When that `Parallel` is mounted in another composition, the reason can read `unknown error`, as it already does in a run that never paused.

What stays the same: an answer that is not accepted never closes the question. An approval for another request, a decision for the wrong call, an answer with a missing value, or a decision store or tool catalog that cannot be reached: `resume()` rejects with the same typed error as before, wherever the agent is mounted, and the same checkpoint can be answered again.

One limit: your own `pipeVia()` or graph `join` in front of an agent that asked runs again on a resume. If it throws there, a `Parallel` that accepts failed branches goes on without that branch. The tool does not run, and the merge gets `{ ok: false, error }`.
