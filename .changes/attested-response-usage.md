---
type: added
---
**Report final token usage on an explicitly attested provider response.** Opted-in question usage receipts can read a leaf attempt's final response when it supplies measured counters, an input basis and `final: true`, with no usage callback for that attempt. Missing counters stay unknown, and callbacks and retries keep their existing per-attempt accounting.
