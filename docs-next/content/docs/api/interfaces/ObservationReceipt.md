---
title: ObservationReceipt
---

# Interface: ObservationReceipt

Defined in: [src/answer-validation/verification/observation/types.ts:22](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L22)

The host authenticates one reading for the current run and grant. Use a fresh revision even
when another run reused a provider's call ID. Each key identifies the column being read.

## Properties

### occurrence

> `readonly` **occurrence**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:24](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L24)

***

### revision

> `readonly` **revision**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:25](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L25)

***

### tool

> `readonly` **tool**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:23](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L23)

***

### values

> `readonly` **values**: `Readonly`\<`Record`\<`string`, \{ `measuredAtMs?`: `number`; `scope`: `string`; `snapshot?`: `string`; `subject`: `string`; `unit`: `string`; `value?`: `number` \| `string` \| `boolean`; \}\>\>

Defined in: [src/answer-validation/verification/observation/types.ts:26](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L26)
