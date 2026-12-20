---
title: RecoveryDecision
---

# Interface: RecoveryDecision

Defined in: [src/answer-validation/discovery/types.ts:44](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L44)

A proposed recovery. Only a separate, successful dispatch establishes that it ran.

## Properties

### defaultRecovery

> `readonly` **defaultRecovery**: [`FindingAction`](/docs/api/type-aliases/FindingAction)

Defined in: [src/answer-validation/discovery/types.ts:55](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L55)

***

### recovery

> `readonly` **recovery**: `"ask"` \| `"stop"` \| `"next-scope"` \| `"resolve-identity"` \| `"retry-same-scope"` \| `"read-missing-portion"` \| `"refresh"` \| `"find-inputs"`

Defined in: [src/answer-validation/discovery/types.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L56)

***

### strategyId?

> `readonly` `optional` **strategyId?**: `string`

Defined in: [src/answer-validation/discovery/types.ts:53](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L53)

***

### strategyMode

> `readonly` **strategyMode**: `"auto"` \| `"builtin"` \| `"override"`

Defined in: [src/answer-validation/discovery/types.ts:45](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L45)

***

### strategyOutcome

> `readonly` **strategyOutcome**: `"error"` \| `"missing"` \| `"invalid"` \| `"selected"` \| `"ambiguous"` \| `"inapplicable"`

Defined in: [src/answer-validation/discovery/types.ts:46](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L46)

***

### strategyVersion?

> `readonly` `optional` **strategyVersion?**: `string`

Defined in: [src/answer-validation/discovery/types.ts:54](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L54)
