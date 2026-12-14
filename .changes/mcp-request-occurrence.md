---
type: added
---
**Match MCP request attempts to their exact outer tool call.** The `agentfootprint.tools.request_attempts` event now carries the optional `callOccurrenceKey` from its dispatch, including after approval. This distinguishes siblings that share a provider ID. Nested calls and older recordings can omit the key. An answered retry within one request leaves any other failed call unresolved.
