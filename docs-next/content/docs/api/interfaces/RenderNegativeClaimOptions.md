---
title: RenderNegativeClaimOptions
---

# Interface: RenderNegativeClaimOptions

Defined in: [src/answer-validation/explanation/negative.ts:9](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/negative.ts#L9)

## Properties

### authorize

> `readonly` **authorize**: (`claim`, `index`) => `boolean`

Defined in: [src/answer-validation/explanation/negative.ts:18](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/negative.ts#L18)

Recheck access to this search, its scope and all text in the statement.
It can include quoted search terms, results and limits.

#### Parameters

##### claim

[`DeliveredNegative`](/docs/api/interfaces/DeliveredNegative)

##### index

`number`

#### Returns

`boolean`

***

### content

> `readonly` **content**: `string` \| `undefined`

Defined in: [src/answer-validation/explanation/negative.ts:13](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/negative.ts#L13)

***

### index

> `readonly` **index**: `number`

Defined in: [src/answer-validation/explanation/negative.ts:15](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/negative.ts#L15)

Zero-based position in the declared negatives array.

***

### negatives

> `readonly` **negatives**: `AnswerNegativesPayload` \| `undefined`

Defined in: [src/answer-validation/explanation/negative.ts:12](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/negative.ts#L12)

***

### report

> `readonly` **report**: [`AnswerValidationReport`](/docs/api/interfaces/AnswerValidationReport) \| `undefined`

Defined in: [src/answer-validation/explanation/negative.ts:11](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/negative.ts#L11)

The final report and search record for the same successfully delivered bytes.
