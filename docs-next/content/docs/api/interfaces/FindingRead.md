---
title: FindingRead
---

# Interface: FindingRead

Defined in: [src/answer-validation/discovery/types.ts:60](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L60)

## Properties

### action

> `readonly` **action**: [`FindingAction`](/docs/api/type-aliases/FindingAction) \| `"initial"`

Defined in: [src/answer-validation/discovery/types.ts:65](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L65)

***

### challenge?

> `readonly` `optional` **challenge?**: [`InvestigationTest`](/docs/api/interfaces/InvestigationTest)

Defined in: [src/answer-validation/discovery/types.ts:61](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L61)

***

### finder

> `readonly` **finder**: [`FinderSpec`](/docs/api/interfaces/FinderSpec)

Defined in: [src/answer-validation/discovery/types.ts:63](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L63)

***

### previous?

> `readonly` `optional` **previous?**: `string`

Defined in: [src/answer-validation/discovery/types.ts:67](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L67)

Previous host result to repair. Never concatenate overlapping result sets.

***

### recoveryStrategy?

> `readonly` `optional` **recoveryStrategy?**: `object`

Defined in: [src/answer-validation/discovery/types.ts:69](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L69)

Use this identity to select an approved implementation in the host dispatcher.

#### id

> `readonly` **id**: `string`

#### version

> `readonly` **version**: `string`

***

### request

> `readonly` **request**: [`FindingRequest`](/docs/api/interfaces/FindingRequest)

Defined in: [src/answer-validation/discovery/types.ts:62](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L62)

***

### scope

> `readonly` **scope**: `string`

Defined in: [src/answer-validation/discovery/types.ts:64](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L64)
