---
title: RecoveryDecision
---

# Interface: RecoveryDecision

Defined in: [src/answer-validation/discovery/types.ts:45](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L45)

A proposed recovery. Only a separate, successful dispatch establishes that it ran.

## Properties

### defaultRecovery

> `readonly` **defaultRecovery**: [`FindingAction`](/docs/api/type-aliases/FindingAction)

Defined in: [src/answer-validation/discovery/types.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L56)

***

### recovery

> `readonly` **recovery**: `"ask"` \| `"stop"` \| `"next-scope"` \| `"resolve-identity"` \| `"retry-same-scope"` \| `"read-missing-portion"` \| `"refresh"` \| `"find-inputs"`

Defined in: [src/answer-validation/discovery/types.ts:57](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L57)

***

### strategyId?

> `readonly` `optional` **strategyId?**: `string`

Defined in: [src/answer-validation/discovery/types.ts:54](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L54)

***

### strategyMode

> `readonly` **strategyMode**: `"auto"` \| `"builtin"` \| `"override"`

Defined in: [src/answer-validation/discovery/types.ts:46](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L46)

***

### strategyOutcome

> `readonly` **strategyOutcome**: `"error"` \| `"missing"` \| `"invalid"` \| `"selected"` \| `"ambiguous"` \| `"inapplicable"`

Defined in: [src/answer-validation/discovery/types.ts:47](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L47)

***

### strategyVersion?

> `readonly` `optional` **strategyVersion?**: `string`

Defined in: [src/answer-validation/discovery/types.ts:55](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L55)
