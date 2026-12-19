---
title: RequestedFactCatalog
---

# Interface: RequestedFactCatalog

Defined in: [src/answer-validation/requestedFacts/fromQuestion.ts:6](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/requestedFacts/fromQuestion.ts#L6)

Per-request, app-owned vocabulary for one authorized subject and scope.

## Properties

### fields

> `readonly` **fields**: readonly `object`[]

Defined in: [src/answer-validation/requestedFacts/fromQuestion.ts:9](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/requestedFacts/fromQuestion.ts#L9)

Exact, case-sensitive aliases. Keep units and scope distinctions explicit.

***

### frames?

> `readonly` `optional` **frames?**: readonly `object`[]

Defined in: [src/answer-validation/requestedFacts/fromQuestion.ts:14](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/requestedFacts/fromQuestion.ts#L14)

Literal text surrounding a list. Defaults to an unadorned list.

***

### requestId

> `readonly` **requestId**: `string`

Defined in: [src/answer-validation/requestedFacts/fromQuestion.ts:7](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/requestedFacts/fromQuestion.ts#L7)

***

### separators?

> `readonly` `optional` **separators?**: readonly `string`[]

Defined in: [src/answer-validation/requestedFacts/fromQuestion.ts:16](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/requestedFacts/fromQuestion.ts#L16)

Exact joins, including spaces. Defaults to ' and ' and ', '.
