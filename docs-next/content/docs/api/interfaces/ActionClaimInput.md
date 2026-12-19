---
title: ActionClaimInput
---

# Interface: ActionClaimInput

Defined in: [src/answer-validation/correction/types.ts:15](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L15)

One assertion about *all* executions of one tool in one completed run.
The host supplies the authenticated history. Never infer a claim, author
or display from draft text, an assessment label or a transport event.

## Properties

### challenged

> `readonly` **challenged**: `boolean`

Defined in: [src/answer-validation/correction/types.ts:46](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L46)

Whether the person challenged this assertion before the reply.

***

### claim?

> `readonly` `optional` **claim?**: `Link` & `object`

Defined in: [src/answer-validation/correction/types.ts:22](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L22)

Exact assertion in that message. Omit for unlinked prose.

#### Type Declaration

##### calls

> `readonly` **calls**: `number`

##### displayName

> `readonly` **displayName**: `string`

Approved short topic, e.g. “rain” or “CPU”. Never a model-supplied name.

##### timeouts?

> `readonly` `optional` **timeouts?**: `number`

When present, the exact number of those executions claimed to have timed out.

##### tool

> `readonly` **tool**: `string`

***

### model?

> `readonly` `optional` **model?**: `Link` & `object`

Defined in: [src/answer-validation/correction/types.ts:49](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L49)

Host receipt linked to the original message. Keep the actual model words
private. A spent feedback opportunity with no answer has no text.

#### Type Declaration

##### author

> `readonly` **author**: `"model"`

##### feedback

> `readonly` **feedback**: `boolean`

##### text?

> `readonly` `optional` **text?**: `string`

***

### prior

> `readonly` **prior**: `Link` & `object`

Defined in: [src/answer-validation/correction/types.ts:17](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L17)

Author of this assertion, including any change made after generation.

#### Type Declaration

##### author

> `readonly` **author**: `"unknown"` \| `"app"` \| `"model"` \| `"parser"` \| `"renderer"` \| `"framework"`

##### delivery

> `readonly` **delivery**: `"unknown"` \| `"displayed"` \| `"intercepted"`

***

### record?

> `readonly` `optional` **record?**: `object`

Defined in: [src/answer-validation/correction/types.ts:30](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L30)

#### completed

> `readonly` **completed**: `true`

#### failures?

> `readonly` `optional` **failures?**: readonly `object`[]

Project only failed tool rows with engine categories from this run's
call-not-completed reasons. Never provider attempts or exception text.

#### runId

> `readonly` **runId**: `string`

#### toolCalls

> `readonly` **toolCalls**: [`AnswerToolCallsView`](/docs/api/interfaces/AnswerToolCallsView)

Retain the original AnswerValidationContext.toolCalls for this completed run.
