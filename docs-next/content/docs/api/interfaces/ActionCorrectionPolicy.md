---
title: ActionCorrectionPolicy
---

# Interface: ActionCorrectionPolicy

Defined in: [src/answer-validation/correction/types.ts:74](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L74)

Live host ports only. The host owns policy, budgets and the durable
one-attempt reservation for each prior assertion across retries.

## Methods

### attempt()?

> `optional` **attempt**(`facts`): \{ `author`: `"model"`; `text`: `string`; \} \| `Promise`\<\{ `author`: `"model"`; `text`: `string`; \} \| `undefined`\> \| `undefined`

Defined in: [src/answer-validation/correction/types.ts:79](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L79)

Supply only if correcting the model is permitted. Called at most once
per invocation. Capture the unmodified reply in authorized history.

#### Parameters

##### facts

###### assertion

`string`

Only the count and/or outcomes disproved by this record.

###### challenged

`boolean`

###### observation

`string`

#### Returns

\{ `author`: `"model"`; `text`: `string`; \} \| `Promise`\<\{ `author`: `"model"`; `text`: `string`; \} \| `undefined`\> \| `undefined`

***

### authorized()

> **authorized**(): `boolean`

Defined in: [src/answer-validation/correction/types.ts:76](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L76)

Current authority to use this record and deliver the permitted correction.

#### Returns

`boolean`
