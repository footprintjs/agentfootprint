---
type: breaking
---
**Use a shared Foottrace reader for saved records.** AgentFootprint now requires a newer FootPrintJS peer and the current major release of Foottrace.

Migration: Update FootPrintJS and any direct Foottrace dependency to the ranges in the package manifest. Refresh your lockfile and run `npm ls foottrace --all` to confirm that the agent and engine share one copy. Older records may lack evidence that the new reader needs. Keep those answers unknown.
