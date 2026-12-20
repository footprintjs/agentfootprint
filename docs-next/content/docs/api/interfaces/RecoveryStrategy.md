---
title: RecoveryStrategy
---

# Interface: RecoveryStrategy

Defined in: [src/answer-validation/discovery/types.ts:29](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L29)

Trusted, synchronous policy. Use stable, non-sensitive labels in saved decisions.

## Properties

### choose

> `readonly` **choose**: (`context`) => [`RecoveryChoice`](/docs/api/type-aliases/RecoveryChoice)

Defined in: [src/answer-validation/discovery/types.ts:34](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L34)

#### Parameters

##### context

[`RecoveryContext`](/docs/api/interfaces/RecoveryContext)

#### Returns

[`RecoveryChoice`](/docs/api/type-aliases/RecoveryChoice)

***

### id

> `readonly` **id**: `string`

Defined in: [src/answer-validation/discovery/types.ts:30](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L30)

***

### matches

> `readonly` **matches**: (`context`) => `boolean`

Defined in: [src/answer-validation/discovery/types.ts:33](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L33)

#### Parameters

##### context

[`RecoveryContext`](/docs/api/interfaces/RecoveryContext)

#### Returns

`boolean`

***

### priority

> `readonly` **priority**: `number`

Defined in: [src/answer-validation/discovery/types.ts:32](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L32)

***

### version

> `readonly` **version**: `string`

Defined in: [src/answer-validation/discovery/types.ts:31](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L31)
