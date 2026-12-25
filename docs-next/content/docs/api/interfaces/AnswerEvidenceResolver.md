---
title: AnswerEvidenceResolver
---

# Interface: AnswerEvidenceResolver

Defined in: [src/answer-validation/types.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L56)

Read-only, bounded, and pre-bound to the run's artifact scope.

## Methods

### resolve()

> **resolve**(`ref`, `options`): `Promise`\<`AnswerEvidenceResolution`\>

Defined in: [src/answer-validation/types.ts:58](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L58)

Exact kind match, as with tool wants. No listing or automatic parent walk.

#### Parameters

##### ref

`string`

##### options

###### kind

`string`

#### Returns

`Promise`\<`AnswerEvidenceResolution`\>
