---
type: fixed
---
**Bedrock system profiles use the declared cache policy for Claude Opus 4.8.** Requests keep their selected model ID. When a requested cache policy cannot apply, the run configuration identifies whether the model, provider or host strategy override selected no caching. Each Agent call receipt also identifies where its strategy came from, including when a host supplied the same breakpoint strategy that the adapter would normally select.
