---
type: fixed
---
**A failed child is reported the same way on every supported FootPrintJS.** On FootPrintJS 16, a `graph()` whose agent was alone in its level and ended on a refusal (a denied message, a policy halt, a refused answer) sent no `composition.exit` event, and inside another composition its error lost the graph's and the node's name. Both are back. `swarm()` now stops with `Swarm: router must return a RoutingDecision object` when its router answers with something else; before FootPrintJS 16 it went on with the decision of the round before.

On FootPrintJS 16, a `Parallel` whose branches are all required stops as soon as one of them ends on a refusal, as it already did for a thrown error. `run()` then reports `required branch 'x' failed: ...`. Inside another composition you get the branch's own error and no `composition.exit` for the Parallel, the limit already documented for thrown errors.

Correction to the 22.1.2 notes: FootPrintJS 16.0.0 does not give every step its own copy of what it reads. The saving described there holds either way.
