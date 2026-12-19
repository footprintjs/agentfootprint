---
title: FindingField
---

# Interface: FindingField

Defined in: [src/answer-validation/discovery/types.ts:64](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L64)

## Properties

### id

> `readonly` **id**: `string`

Defined in: [src/answer-validation/discovery/types.ts:65](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L65)

***

### observations

> `readonly` **observations**: readonly `object`[]

Defined in: [src/answer-validation/discovery/types.ts:70](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L70)

Observed counts only. This never asserts a computed measurement.

***

### reason

> `readonly` **reason**: `"exact-match"` \| `"invalid-catalog"` \| `"missing-finder"` \| `"ambiguous-finder"` \| [`FindingReason`](/docs/api/type-aliases/FindingReason) \| [`FindingStop`](/docs/api/type-aliases/FindingStop)

Defined in: [src/answer-validation/discovery/types.ts:67](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L67)

***

### status

> `readonly` **status**: `"unknown"` \| `"partial"` \| `"found"` \| `"absent-in-scope"`

Defined in: [src/answer-validation/discovery/types.ts:66](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L66)

***

### stopped?

> `readonly` `optional` **stopped?**: [`FindingStop`](/docs/api/type-aliases/FindingStop)

Defined in: [src/answer-validation/discovery/types.ts:68](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L68)
