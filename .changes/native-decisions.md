---
type: added
---
**Inspect model attempts and stage decisions.** Attach `decisionRecorder` to keep a bounded record of delivered decisions, including the count omitted by that recorder. Enable `recordGatewayAttempts` to follow actual Invoke Model Gateway sends through completion, error, cancellation or timeout. The provider continues to own retry policy.
