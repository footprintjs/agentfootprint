---
title: InvestigationSource
---

# Interface: InvestigationSource

Defined in: [src/answer-validation/discovery/investigation/types.ts:6](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L6)

A request-local reference. No prompt, arguments, values, or chain of thought.

## Properties

### active

> `readonly` **active**: `boolean`

Defined in: [src/answer-validation/discovery/investigation/types.ts:12](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L12)

Applicability to this fact, attested by the host.

***

### id

> `readonly` **id**: `string`

Defined in: [src/answer-validation/discovery/investigation/types.ts:7](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L7)

***

### kind

> `readonly` **kind**: `"user"` \| `"policy"` \| `"result"` \| `"note"` \| `"history"` \| `"assumption"`

Defined in: [src/answer-validation/discovery/investigation/types.ts:9](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L9)

***

### occurrence

> `readonly` **occurrence**: `string`

Defined in: [src/answer-validation/discovery/investigation/types.ts:8](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L8)

***

### role

> `readonly` **role**: `SourceRole`

Defined in: [src/answer-validation/discovery/investigation/types.ts:10](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L10)

***

### supplied

> `readonly` **supplied**: `boolean`

Defined in: [src/answer-validation/discovery/investigation/types.ts:13](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L13)
