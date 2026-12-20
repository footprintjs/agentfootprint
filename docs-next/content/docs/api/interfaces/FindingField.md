---
title: FindingField
---

# Interface: FindingField

Defined in: [src/answer-validation/discovery/types.ts:117](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L117)

## Properties

### id

> `readonly` **id**: `string`

Defined in: [src/answer-validation/discovery/types.ts:118](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L118)

***

### observations

> `readonly` **observations**: readonly `object`[]

Defined in: [src/answer-validation/discovery/types.ts:125](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L125)

Observed counts only. This never asserts a computed measurement.

***

### reason

> `readonly` **reason**: `"exact-match"` \| `"invalid-catalog"` \| `"missing-finder"` \| `"ambiguous-finder"` \| [`FindingReason`](/docs/api/type-aliases/FindingReason) \| [`FindingStop`](/docs/api/type-aliases/FindingStop)

Defined in: [src/answer-validation/discovery/types.ts:120](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L120)

***

### recoveryDecision?

> `readonly` `optional` **recoveryDecision?**: [`RecoveryDecision`](/docs/api/interfaces/RecoveryDecision)

Defined in: [src/answer-validation/discovery/types.ts:123](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L123)

Available for configured strategies when an eligible recovery was considered.

***

### status

> `readonly` **status**: `"unknown"` \| `"partial"` \| `"found"` \| `"absent-in-scope"`

Defined in: [src/answer-validation/discovery/types.ts:119](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L119)

***

### stopped?

> `readonly` `optional` **stopped?**: [`FindingStop`](/docs/api/type-aliases/FindingStop)

Defined in: [src/answer-validation/discovery/types.ts:121](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L121)
