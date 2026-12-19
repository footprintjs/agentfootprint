---
title: FindingAssessment
---

# Interface: FindingAssessment

Defined in: [src/answer-validation/discovery/policy/types.ts:100](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L100)

A proposal only. Neither a grant to execute a recovery nor a verdict on an answer.

## Properties

### reason

> `readonly` **reason**: [`FindingReason`](/docs/api/type-aliases/FindingReason)

Defined in: [src/answer-validation/discovery/policy/types.ts:102](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L102)

***

### recovery

> `readonly` **recovery**: `"ask"` \| `"stop"` \| `"next-scope"` \| `"resolve-identity"` \| `"retry-same-scope"` \| `"read-missing-portion"` \| `"refresh"` \| `"find-inputs"`

Defined in: [src/answer-validation/discovery/policy/types.ts:103](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L103)

***

### scope?

> `readonly` `optional` **scope?**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:113](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L113)

The scope with a gap, or the next required scope when proposing another source.

***

### status

> `readonly` **status**: `"unknown"` \| `"partial"` \| `"found"` \| `"absent-in-scope"`

Defined in: [src/answer-validation/discovery/policy/types.ts:101](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L101)
