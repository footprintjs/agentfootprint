---
type: added
---
**Report a page tool's status on resume.** Pass `resumeToolResult({ status, content })` to `agent.resume` after `pauseHere`. A declared failure or refusal now reaches saved history and supported providers just as it does for a direct tool return. Ordinary strings and JSON still pass through as answers.

**Report final token usage on an explicitly attested provider response.** Opted-in question usage receipts can read a leaf attempt's final response when it supplies measured counters, an input basis and `final: true`, with no usage callback for that attempt. Missing counters stay unknown, and callbacks and retries keep their existing per-attempt accounting.

**Bedrock prompt caching now recognizes Claude Opus 4.8 system profiles.** Converse and ConverseStream keep the requested profile ID or ARN and use the model's existing cache limits. Explicit application profile mappings still work.

**Request one Claude tool call per reply on Bedrock.** Set `parallelToolCalls: false` to request sequential tool use on both Converse transports. A named choice keeps its name. The default request stays unchanged.
