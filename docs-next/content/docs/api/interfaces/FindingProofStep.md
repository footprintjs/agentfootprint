---
title: FindingProofStep
---

# Interface: FindingProofStep

Defined in: [src/answer-validation/discovery/replay/types.ts:48](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/replay/types.ts#L48)

One permitted decision or observation. Its parents are navigable within this pin only.

## Properties

### facts

> `readonly` **facts**: `Readonly`\<`Record`\<`string`, `string` \| `boolean` \| `number` \| `null` \| readonly `string`[]\>\>

Defined in: [src/answer-validation/discovery/replay/types.ts:52](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/replay/types.ts#L52)

***

### id

> `readonly` **id**: `string`

Defined in: [src/answer-validation/discovery/replay/types.ts:50](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/replay/types.ts#L50)

***

### parents

> `readonly` **parents**: readonly [`FindingProofLink`](/docs/api/interfaces/FindingProofLink)[]

Defined in: [src/answer-validation/discovery/replay/types.ts:53](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/replay/types.ts#L53)

***

### stage

> `readonly` **stage**: `string`

Defined in: [src/answer-validation/discovery/replay/types.ts:51](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/replay/types.ts#L51)

***

### status

> `readonly` **status**: `"recorded"`

Defined in: [src/answer-validation/discovery/replay/types.ts:49](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/replay/types.ts#L49)
