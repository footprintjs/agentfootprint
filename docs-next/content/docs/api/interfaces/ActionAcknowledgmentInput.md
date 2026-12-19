---
title: ActionAcknowledgmentInput
---

# Interface: ActionAcknowledgmentInput

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:34](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L34)

## Properties

### binding

> `readonly` **binding**: [`ActionClaimBinding`](/docs/api/interfaces/ActionClaimBinding)

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:36](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L36)

***

### history

> `readonly` **history**: [`ActionClaimInput`](/docs/api/interfaces/ActionClaimInput)

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:35](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L35)

***

### receipt

> `readonly` **receipt**: `object`

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:38](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L38)

Host authenticates authorship, content and the link to this specific prior assertion.

#### author

> `readonly` **author**: `"model"`

#### claimId

> `readonly` **claimId**: `string`

#### feedback

> `readonly` **feedback**: `boolean`

#### messageId

> `readonly` **messageId**: `string`

#### parsed?

> `readonly` `optional` **parsed?**: [`ActionCorrectionResponse`](/docs/api/interfaces/ActionCorrectionResponse)

Optional parser output for comparison only.

#### response

> `readonly` **response**: [`ActionCorrectionResponse`](/docs/api/interfaces/ActionCorrectionResponse)

#### responseId

> `readonly` **responseId**: `string`

#### runId

> `readonly` **runId**: `string`
