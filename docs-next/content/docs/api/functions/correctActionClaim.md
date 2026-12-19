---
title: correctActionClaim
---

# Function: correctActionClaim()

> **correctActionClaim**(`input`, `policy`): `Promise`\<[`ActionClaimAssessment`](/docs/api/interfaces/ActionClaimAssessment)\>

Defined in: [src/answer-validation/correction/index.ts:33](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/index.ts#L33)

Ask the host for at most one admission to a proved, displayed model error.
The host owns the correction budget across retries. Omitting the attempt
selects a framework correction. Use assessActionClaim for replay.

## Parameters

### input

[`ActionClaimInput`](/docs/api/interfaces/ActionClaimInput)

### policy

[`ActionCorrectionPolicy`](/docs/api/interfaces/ActionCorrectionPolicy)

## Returns

`Promise`\<[`ActionClaimAssessment`](/docs/api/interfaces/ActionClaimAssessment)\>
