---
title: FindingHost
---

# Interface: FindingHost

Defined in: [src/answer-validation/discovery/types.ts:81](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L81)

## Properties

### investigation?

> `readonly` `optional` **investigation?**: [`FindingInvestigation`](/docs/api/interfaces/FindingInvestigation)

Defined in: [src/answer-validation/discovery/types.ts:82](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L82)

***

### recoveryStrategies?

> `readonly` `optional` **recoveryStrategies?**: readonly [`RecoveryStrategy`](/docs/api/interfaces/RecoveryStrategy)[]

Defined in: [src/answer-validation/discovery/types.ts:84](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L84)

Optional host-only code. Registration does not grant a read.

## Methods

### authorize()

> **authorize**(`read`): [`FindingGrant`](/docs/api/interfaces/FindingGrant) \| `undefined`

Defined in: [src/answer-validation/discovery/types.ts:86](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L86)

Recheck caller, scope, binding, operation, source revision and charge synchronously.

#### Parameters

##### read

[`FindingRead`](/docs/api/interfaces/FindingRead)

#### Returns

[`FindingGrant`](/docs/api/interfaces/FindingGrant) \| `undefined`

***

### canUse()

> **canUse**(`read`, `occurrence`): `boolean`

Defined in: [src/answer-validation/discovery/types.ts:98](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L98)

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

Defined in: [src/answer-validation/discovery/types.ts:88](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L88)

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
