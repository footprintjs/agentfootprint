---
title: FindingReviewAttempt
---

# Interface: FindingReviewAttempt

Defined in: [src/answer-validation/discovery/investigation/types.ts:59](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L59)

One executed branch of a scoped finding review. No free text or identifiers.

## Properties

### branch

> `readonly` **branch**: `"gap"` \| `"accept"` \| `"repair"` \| `"block"`

Defined in: [src/answer-validation/discovery/investigation/types.ts:62](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L62)

***

### claim

> `readonly` **claim**: `"unknown"` \| `"absent"` \| `"present"`

Defined in: [src/answer-validation/discovery/investigation/types.ts:60](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L60)

***

### evidence

> `readonly` **evidence**: `"unavailable"` \| `"match"` \| `"scoped-absence"` \| `"incomplete"`

Defined in: [src/answer-validation/discovery/investigation/types.ts:61](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L61)

***

### route

> `readonly` **route**: `"supported"` \| `"unresolved"` \| `"withheld"` \| `"revise"`

Defined in: [src/answer-validation/discovery/investigation/types.ts:63](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L63)
