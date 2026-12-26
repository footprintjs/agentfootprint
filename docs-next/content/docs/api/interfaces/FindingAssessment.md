---
title: FindingAssessment
---

# Interface: FindingAssessment

Defined in: [src/answer-validation/discovery/policy/types.ts:105](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L105)

A proposal only. Neither a grant to execute a recovery nor a verdict on an answer.

## Properties

### reason

> `readonly` **reason**: [`FindingReason`](/docs/api/type-aliases/FindingReason)

Defined in: [src/answer-validation/discovery/policy/types.ts:107](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L107)

***

### recovery

> `readonly` **recovery**: `"ask"` \| `"stop"` \| `"next-scope"` \| `"resolve-identity"` \| `"retry-same-scope"` \| `"read-missing-portion"` \| `"refresh"` \| `"find-inputs"`

Defined in: [src/answer-validation/discovery/policy/types.ts:108](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L108)

***

### scope?

> `readonly` `optional` **scope?**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:118](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L118)

The scope with a gap, or the next required scope when proposing another source.

***

### status

> `readonly` **status**: `"unknown"` \| `"partial"` \| `"found"` \| `"absent-in-scope"`

Defined in: [src/answer-validation/discovery/policy/types.ts:106](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L106)
