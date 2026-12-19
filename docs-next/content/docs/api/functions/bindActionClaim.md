---
title: bindActionClaim
---

# Function: bindActionClaim()

> **bindActionClaim**(`history`, `claimId`, `responseId`, `feedback`, `options?`): [`ActionClaimBinding`](/docs/api/interfaces/ActionClaimBinding) \| `undefined`

Defined in: [src/answer-validation/correction/binding.ts:57](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/binding.ts#L57)

Pin the displayed assertion before obtaining a response. Use authenticated
host history and fresh IDs. Store the result with that history, privately.

## Parameters

### history

[`ActionClaimInput`](/docs/api/interfaces/ActionClaimInput)

### claimId

`string`

### responseId

`string`

### feedback

`boolean`

### options?

`Options` = `{}`

## Returns

[`ActionClaimBinding`](/docs/api/interfaces/ActionClaimBinding) \| `undefined`
