---
type: fixed
---
**A refused `graph()` node, a refused `Parallel` branch and a bad `swarm()` router answer are reported the same way on every supported FootPrintJS.** On FootPrintJS 16, a `graph()` whose agent was alone in its level and ended on a refusal (a denied message, a policy halt, a refused answer) sent no `composition.exit` event, and inside another composition its error lost the graph's and the node's name. Both are back. `swarm()` now stops with the reason when its router answers with something that is not a routing decision. Before FootPrintJS 16, from the second round on, it went on with the decision of the round before.

On FootPrintJS 16, a `Parallel` inside another composition lost its own name in the error when a branch ended on a refusal. When its merge had accepted the refusal and a later step failed, the outer composition gave the refusal as the reason. And a branch that paused, was resumed and was then refused rejected the whole run instead of reaching the merge. All three now read as on FootPrintJS 15. One exception stays: a refusal inside a `Parallel` whose branches are all required, accepted by the composition around it, can still be given as the reason of a later failure.

When a merge accepts a refused branch, the run's record now names the branch and the kind of error on the merge step, under `failedBranches`, and no longer shows the error on the branch's own step. The error's text is left out of that note, because it can hold something you hide in the record.

A failed `graph()` node or `Parallel` branch whose id is also a name every JavaScript object has, such as `toString`, is now reported as failed. It was missed, and the run could end `ok`.

On FootPrintJS 16 and later, a `Parallel` whose branches are all required stops as soon as one of them ends on a refusal, as it already did for a thrown error. `run()` then reports `required branch 'x' failed: ...`. Inside another composition you get the branch's own error and no `composition.exit` for the Parallel, the limit already documented for thrown errors.

Correction to the 22.1.2 notes: FootPrintJS 16.0.0 does not give every step its own copy of what it reads. The saving described there holds either way.
