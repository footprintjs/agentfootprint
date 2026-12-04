---
type: fixed
---
**Record checks on host-owned argument values.** Enroll a statically registered tool with `withInitialArgumentConstraint` from `agentfootprint/security`. Initial model calls record the allowed-values check under the run's redaction policy, or record a stable reason when admission is refused. Inner `ctx.tools.call` calls, approval-resumed calls, tools supplied only by `.toolProvider()`, and direct calls to the enrolled wrapper's `execute` still refuse entry. The tool schema stays fixed, and host acknowledgement still governs entry.
