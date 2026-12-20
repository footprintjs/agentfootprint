---
title: RenderNegativeClaimOptions
---

# Interface: RenderNegativeClaimOptions

Defined in: [src/answer-validation/explanation/negative.ts:11](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/negative.ts#L11)

## Properties

### authorize

> `readonly` **authorize**: (`claim`, `index`) => `boolean`

Defined in: [src/answer-validation/explanation/negative.ts:20](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/negative.ts#L20)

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

Defined in: [src/answer-validation/explanation/negative.ts:15](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/negative.ts#L15)

***

### index

> `readonly` **index**: `number`

Defined in: [src/answer-validation/explanation/negative.ts:17](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/negative.ts#L17)

Zero-based position in the declared negatives array.

***

### negatives

> `readonly` **negatives**: `AnswerNegativesPayload` \| `undefined`

Defined in: [src/answer-validation/explanation/negative.ts:14](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/negative.ts#L14)

***

### report

> `readonly` **report**: [`AnswerValidationReport`](/docs/api/interfaces/AnswerValidationReport) \| `undefined`

Defined in: [src/answer-validation/explanation/negative.ts:13](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/negative.ts#L13)

The final report and search record for the same successfully delivered bytes.
