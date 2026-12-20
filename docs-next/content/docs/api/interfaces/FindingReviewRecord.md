---
title: FindingReviewRecord
---

# Interface: FindingReviewRecord

Defined in: [src/answer-validation/discovery/investigation/types.ts:67](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L67)

Keep this reply beside the original trusted pin. Only replay may be shared with an authorized viewer.

## Properties

### decision

> `readonly` **decision**: `object`

Defined in: [src/answer-validation/discovery/investigation/types.ts:68](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L68)

#### investigation?

> `readonly` `optional` **investigation?**: [`InvestigationTrace`](/docs/api/interfaces/InvestigationTrace)

#### note?

> `readonly` `optional` **note?**: `"unavailable"` \| `"match-recorded"` \| `"complete-negative"` \| `"incomplete-coverage"`

#### revisit?

> `readonly` `optional` **revisit?**: `"result"` \| `"coverage"` \| `"target"` \| `"goal"`

#### route

> `readonly` **route**: `"supported"` \| `"unresolved"` \| `"withheld"` \| `"revise"`

***

### reason?

> `readonly` `optional` **reason?**: [`FindingReviewReason`](/docs/api/type-aliases/FindingReviewReason)

Defined in: [src/answer-validation/discovery/investigation/types.ts:75](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L75)

Host diagnostic only. Never forward this to the model.

***

### replay

> `readonly` **replay**: `object`

Defined in: [src/answer-validation/discovery/investigation/types.ts:76](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L76)

#### attempts

> `readonly` **attempts**: readonly [`FindingReviewAttempt`](/docs/api/interfaces/FindingReviewAttempt)[]

#### stopped?

> `readonly` `optional` **stopped?**: `"before-review"` \| `"during-review"`

#### version

> `readonly` **version**: `1`
