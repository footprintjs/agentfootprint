---
title: FindingHost
---

# Interface: FindingHost

Defined in: [src/answer-validation/discovery/types.ts:29](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L29)

## Methods

### authorize()

> **authorize**(`read`): [`FindingGrant`](/docs/api/interfaces/FindingGrant) \| `undefined`

Defined in: [src/answer-validation/discovery/types.ts:31](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L31)

Recheck caller, scope, binding, operation, source revision and charge synchronously.

#### Parameters

##### read

[`FindingRead`](/docs/api/interfaces/FindingRead)

#### Returns

[`FindingGrant`](/docs/api/interfaces/FindingGrant) \| `undefined`

***

### canUse()

> **canUse**(`read`, `occurrence`): `boolean`

Defined in: [src/answer-validation/discovery/types.ts:43](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L43)

Current permission to interpret and release a result. Never inferred from dispatch.

#### Parameters

##### read

[`FindingRead`](/docs/api/interfaces/FindingRead)

##### occurrence

`string`

#### Returns

`boolean`

***

### dispatch()

> **dispatch**(`read`, `grant`, `signal?`): `Promise`\<\{ `inputId`: `string`; `receipt`: [`FindingReceipt`](/docs/api/interfaces/FindingReceipt); `resultId`: `string`; \}\>

Defined in: [src/answer-validation/discovery/types.ts:33](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L33)

Normal host tool dispatch. Return the projected receipt of this exact served result.

#### Parameters

##### read

[`FindingRead`](/docs/api/interfaces/FindingRead)

##### grant

[`FindingGrant`](/docs/api/interfaces/FindingGrant)

##### signal?

`AbortSignal`

#### Returns

`Promise`\<\{ `inputId`: `string`; `receipt`: [`FindingReceipt`](/docs/api/interfaces/FindingReceipt); `resultId`: `string`; \}\>
