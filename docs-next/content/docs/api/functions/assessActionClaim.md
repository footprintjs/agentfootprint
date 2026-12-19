---
title: assessActionClaim
---

# Function: assessActionClaim()

> **assessActionClaim**(`input`, `authorized`): [`ActionClaimAssessment`](/docs/api/interfaces/ActionClaimAssessment)

Defined in: [src/answer-validation/correction/index.ts:16](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/index.ts#L16)

Compare an earlier action claim on live or reopened history. Supply fresh
authorization every time. This never calls a tool, model or host callback.
A proposal to display a correction does not certify that it reached anyone.

## Parameters

### input

[`ActionClaimInput`](/docs/api/interfaces/ActionClaimInput)

### authorized

`boolean`

## Returns

[`ActionClaimAssessment`](/docs/api/interfaces/ActionClaimAssessment)
