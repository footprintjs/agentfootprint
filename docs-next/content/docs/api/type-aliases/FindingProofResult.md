---
title: FindingProofResult
---

# Type Alias: FindingProofResult

> **FindingProofResult** = [`FindingProofStep`](/docs/api/interfaces/FindingProofStep) \| \{ `status`: `"unavailable"`; \} \| \{ `reason`: `"incomplete-evidence"`; `status`: `"unknown"`; \}

Defined in: [src/answer-validation/discovery/replay/types.ts:57](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/replay/types.ts#L57)

An unavailable or incomplete record never proves that a search was empty.
