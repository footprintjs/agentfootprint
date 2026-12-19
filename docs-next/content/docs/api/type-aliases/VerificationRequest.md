---
title: VerificationRequest
---

# Type Alias: VerificationRequest

> **VerificationRequest** = \{ `goals`: readonly `string`[]; `source`: `"app"` \| `"user-confirmed"` \| `"model-proposed"`; \} \| \{ `source`: `"question"`; `text`: `string`; \}

Defined in: [src/answer-validation/verification/planner/index.ts:18](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/planner/index.ts#L18)

Never accept the authority tag from an untrusted model or client.
