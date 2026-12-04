---
type: added
---
**Resolve artifact arguments in enrolled inner tool calls.** A trusted host can
use `enrollInnerArtifactStore` from `agentfootprint/hosting` to bind the store and
exact registrations. Pass `{ resolveWants: true }` to `ctx.tools.call` in a fresh
Agent call. Inner calls still pass the normal permission checks. An inner call
to the automatic `present` tool now reports that it needs model-facing dispatch.
