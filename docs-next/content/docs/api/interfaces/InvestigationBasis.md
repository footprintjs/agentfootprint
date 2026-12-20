---
title: InvestigationBasis
---

# Interface: InvestigationBasis

Defined in: [src/answer-validation/discovery/investigation/types.ts:15](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L15)

## Properties

### call

> `readonly` **call**: `string`

Defined in: [src/answer-validation/discovery/investigation/types.ts:18](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L18)

***

### factId

> `readonly` **factId**: `string`

Defined in: [src/answer-validation/discovery/investigation/types.ts:16](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L16)

***

### proposal?

> `readonly` `optional` **proposal?**: `object`

Defined in: [src/answer-validation/discovery/investigation/types.ts:21](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L21)

Required only for a model proposal. A citation never grants a permission.

#### call

> `readonly` **call**: `string`

#### citations

> `readonly` **citations**: `Readonly`\<`Partial`\<`Record`\<`SourceRole`, `string`\>\>\>

***

### revision

> `readonly` **revision**: `string`

Defined in: [src/answer-validation/discovery/investigation/types.ts:17](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L17)

***

### sources

> `readonly` **sources**: readonly [`InvestigationSource`](/docs/api/interfaces/InvestigationSource)[]

Defined in: [src/answer-validation/discovery/investigation/types.ts:19](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L19)
