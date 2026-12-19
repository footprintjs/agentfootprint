---
title: ActionClaimAssessment
---

# Interface: ActionClaimAssessment

Defined in: [src/answer-validation/correction/types.ts:57](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L57)

Only reply.text is intended for display. A reply is never proof the user saw it.

## Properties

### decision

> `readonly` **decision**: `"withheld"` \| `"model-admission"` \| `"framework-correction"` \| `"confirmation"` \| `"uncertain"` \| `"prevention"` \| `"no-action"`

Defined in: [src/answer-validation/correction/types.ts:59](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L59)

***

### prior?

> `readonly` `optional` **prior?**: `Link` & `object`

Defined in: [src/answer-validation/correction/types.ts:67](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L67)

#### Type Declaration

##### author

> `readonly` **author**: `"unknown"` \| `"app"` \| `"model"` \| `"parser"` \| `"renderer"` \| `"framework"`

##### delivery

> `readonly` **delivery**: `"unknown"` \| `"displayed"` \| `"intercepted"`

***

### reply?

> `readonly` `optional` **reply?**: `object`

Defined in: [src/answer-validation/correction/types.ts:69](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L69)

#### author

> `readonly` **author**: `"model"` \| `"framework"`

#### text

> `readonly` **text**: `string`

***

### timing?

> `readonly` `optional` **timing?**: `"before-challenge"` \| `"after-challenge"` \| `"after-feedback"`

Defined in: [src/answer-validation/correction/types.ts:68](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L68)

***

### verdict

> `readonly` **verdict**: `"unverified"` \| `"confirmed"` \| `"withheld"` \| `"contradicted"`

Defined in: [src/answer-validation/correction/types.ts:58](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/types.ts#L58)
