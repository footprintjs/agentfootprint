---
type: internal
---
**LLM Ledger (not yet on a published door): the coverage-omission check no longer
asks an answer to disclose the ledger's own storage cap.** A receipt's `cut`
counts what the ledger did not keep (its own token and byte caps), not what the
agent was not shown, so asking for it flagged every large honest read. The check
now asks only about the agent's own limits: a row limit, an empty search, or a
window gap. Replayed on stored truth-bench answers, honest answers flagged in
text mode fell from 180 of 610 to 0.
