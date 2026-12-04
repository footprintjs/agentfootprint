---
type: added
---

**Bedrock resource catalogs support qualified resilience wrappers and Claude Opus 4.8 inference-profile caching.** Requests keep their selected model ID. When a requested cache policy cannot apply, the run configuration identifies whether the model, provider or host strategy override selected no caching. Each Agent call receipt also identifies where its strategy came from, including when a host supplied the same breakpoint strategy that the adapter would normally select.

Turn resource catalogs can use `withRetry` and `withCircuitBreaker` around a qualified Bedrock provider. Both arms of `withFallback` must share the native provider and completion policy. With `withTurnCatalogCompletionPolicy`, the host's `afterComplete` hook receives reply text and a copy of the proposed tool calls. A guard refusal ends the call without retrying, and cancellation before response admission withholds the reply. Catalog sends also require the same qualified SDK send method at invocation. A changed or unverifiable sender is refused before dispatch.
