---
type: added
---
**See which inner tool a runbook is waiting for.** Set `forwardInnerToolEvents: true` on `runbookAsTool` to observe each ingredient’s admission, progress and settlement under its parent call. The procedure and its ingredients receive the current run’s supplied identity. Child events belong to the outer run recording and preserve the model’s original tool-call history.
