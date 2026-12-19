---
title: FindingProofHost
---

# Interface: FindingProofHost

Defined in: [src/answer-validation/discovery/replay/types.ts:34](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/replay/types.ts#L34)

Bind one trusted result, a read-only store and a current, synchronous permission check.

## Properties

### authorize

> `readonly` **authorize**: (`reference`) => `boolean`

Defined in: [src/answer-validation/discovery/replay/types.ts:37](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/replay/types.ts#L37)

#### Parameters

##### reference

[`FindingProofAccess`](/docs/api/interfaces/FindingProofAccess)

#### Returns

`boolean`

***

### pin

> `readonly` **pin**: [`FindingProofPin`](/docs/api/interfaces/FindingProofPin)

Defined in: [src/answer-validation/discovery/replay/types.ts:35](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/replay/types.ts#L35)

***

### read

> `readonly` **read**: (`pin`) => `string` \| `Promise`\<`string` \| `undefined`\> \| `undefined`

Defined in: [src/answer-validation/discovery/replay/types.ts:36](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/replay/types.ts#L36)

#### Parameters

##### pin

[`FindingProofPin`](/docs/api/interfaces/FindingProofPin)

#### Returns

`string` \| `Promise`\<`string` \| `undefined`\> \| `undefined`
