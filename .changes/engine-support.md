---
type: changed
---
**Use the latest stable FootPrintJS engine with AgentFootprint.** Existing applications can keep either previously supported engine line. If you write your own sub-flow mappers, keep them synchronous and return values the engine can store. The new engine marks a failed output mapper as a failed step. A linear run rejects, while a best-effort fork keeps the failure in its branch.
