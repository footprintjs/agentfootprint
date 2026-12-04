---
title: TurnResourceCatalog
---

# Interface: TurnResourceCatalog

Defined in: [src/core/agent/turnResourceCatalog/types.ts:32](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/turnResourceCatalog/types.ts#L32)

Capture exactly once per newly admitted turn. Reopen addresses a host-held original snapshot.

## Properties

### continuations?

> `readonly` `optional` **continuations?**: `object`

Defined in: [src/core/agent/turnResourceCatalog/types.ts:48](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/turnResourceCatalog/types.ts#L48)

Required for repeated cold continuation. Keep these bindings with the private snapshot.

#### bind()

> **bind**(`address`, `previousLegId`, `nextLegId`): `boolean`

Atomically inherit the original binding from an authenticated predecessor. Refuse collisions.

##### Parameters

###### address

[`TurnCatalogAddress`](/docs/api/interfaces/TurnCatalogAddress)

###### previousLegId

`string`

###### nextLegId

`string`

##### Returns

`boolean`

#### owns()

> **owns**(`address`, `legId`): `boolean`

Verify the exact capture address belongs to this native leg.

##### Parameters

###### address

[`TurnCatalogAddress`](/docs/api/interfaces/TurnCatalogAddress)

###### legId

`string`

##### Returns

`boolean`

## Methods

### canRead()

> **canRead**(`address`, `reader`): `boolean`

Defined in: [src/core/agent/turnResourceCatalog/types.ts:55](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/turnResourceCatalog/types.ts#L55)

Require an authentic original capture with retainForRecording, plus the current reader grant.

#### Parameters

##### address

[`TurnCatalogAddress`](/docs/api/interfaces/TurnCatalogAddress)

##### reader

`MemoryIdentity`

#### Returns

`boolean`

***

### canRecover()

> **canRecover**(`address`, `identity`): `boolean`

Defined in: [src/core/agent/turnResourceCatalog/types.ts:42](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/turnResourceCatalog/types.ts#L42)

#### Parameters

##### address

[`TurnCatalogAddress`](/docs/api/interfaces/TurnCatalogAddress)

##### identity

`MemoryIdentity`

#### Returns

`boolean`

***

### canServe()

> **canServe**(`address`, `recipient`): `boolean`

Defined in: [src/core/agent/turnResourceCatalog/types.ts:43](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/turnResourceCatalog/types.ts#L43)

#### Parameters

##### address

[`TurnCatalogAddress`](/docs/api/interfaces/TurnCatalogAddress)

##### recipient

###### model

`string`

###### operation

`"Converse"` \| `"ConverseStream"`

#### Returns

`boolean`

***

### capture()

> **capture**(`ctx`, `limits`, `signal?`): `Promise`\<[`TurnCatalogSnapshot`](/docs/api/interfaces/TurnCatalogSnapshot) \| \{ `status`: `"unavailable"` \| `"withheld"`; \} \| `undefined`\>

Defined in: [src/core/agent/turnResourceCatalog/types.ts:33](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/turnResourceCatalog/types.ts#L33)

#### Parameters

##### ctx

[`TurnCatalogContext`](/docs/api/interfaces/TurnCatalogContext)

##### limits

###### bytes

`number`

###### retainForRecording

`boolean`

###### rows

`number`

##### signal?

`AbortSignal`

#### Returns

`Promise`\<[`TurnCatalogSnapshot`](/docs/api/interfaces/TurnCatalogSnapshot) \| \{ `status`: `"unavailable"` \| `"withheld"`; \} \| `undefined`\>

***

### reopen()

> **reopen**(`address`, `signal?`): `Promise`\<[`TurnCatalogSnapshot`](/docs/api/interfaces/TurnCatalogSnapshot) & `object` \| `undefined`\>

Defined in: [src/core/agent/turnResourceCatalog/types.ts:38](https://github.com/footprintjs/agentfootprint/blob/main/src/core/agent/turnResourceCatalog/types.ts#L38)

#### Parameters

##### address

[`TurnCatalogAddress`](/docs/api/interfaces/TurnCatalogAddress)

##### signal?

`AbortSignal`

#### Returns

`Promise`\<[`TurnCatalogSnapshot`](/docs/api/interfaces/TurnCatalogSnapshot) & `object` \| `undefined`\>
