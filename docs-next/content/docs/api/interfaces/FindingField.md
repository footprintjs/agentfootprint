---
title: FindingField
---

# Interface: FindingField

Defined in: [src/answer-validation/discovery/types.ts:120](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L120)

## Properties

### gapScope?

> `readonly` `optional` **gapScope?**: `string`

Defined in: [src/answer-validation/discovery/types.ts:130](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L130)

Requested place associated with the assessment gap, when known.

***

### id

> `readonly` **id**: `string`

Defined in: [src/answer-validation/discovery/types.ts:121](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L121)

***

### observations

> `readonly` **observations**: readonly `object`[]

Defined in: [src/answer-validation/discovery/types.ts:136](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L136)

Observed counts only. This never asserts a computed measurement.

***

### readScopes

> `readonly` **readScopes**: readonly `string`[]

Defined in: [src/answer-validation/discovery/types.ts:126](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L126)

Requested places with accepted receipts, including failed and incomplete reads.

***

### reason

> `readonly` **reason**: `"exact-match"` \| `"invalid-catalog"` \| `"missing-finder"` \| `"ambiguous-finder"` \| [`FindingReason`](/docs/api/type-aliases/FindingReason) \| [`FindingStop`](/docs/api/type-aliases/FindingStop)

Defined in: [src/answer-validation/discovery/types.ts:123](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L123)

***

### recoveryDecision?

> `readonly` `optional` **recoveryDecision?**: [`RecoveryDecision`](/docs/api/interfaces/RecoveryDecision)

Defined in: [src/answer-validation/discovery/types.ts:134](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L134)

Available for configured strategies when an eligible recovery was considered.

***

### status

> `readonly` **status**: `"unknown"` \| `"partial"` \| `"found"` \| `"absent-in-scope"`

Defined in: [src/answer-validation/discovery/types.ts:122](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L122)

***

### stopped?

> `readonly` `optional` **stopped?**: [`FindingStop`](/docs/api/type-aliases/FindingStop)

Defined in: [src/answer-validation/discovery/types.ts:124](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L124)

***

### unconfirmedScope?

> `readonly` `optional` **unconfirmedScope?**: `string`

Defined in: [src/answer-validation/discovery/types.ts:132](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L132)

A dispatch without an accepted receipt. Execution remains unknown.

***

### unreadScopes

> `readonly` **unreadScopes**: readonly `string`[]

Defined in: [src/answer-validation/discovery/types.ts:128](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L128)

Requested places never dispatched. Unconfirmed model proposals expose no names.
