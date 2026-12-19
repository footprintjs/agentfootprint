---
title: ObservationVerificationOptions
---

# Interface: ObservationVerificationOptions

Defined in: [src/answer-validation/verification/observation/types.ts:43](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L43)

Host-authorized readings only. A tool name or provider call ID alone cannot authenticate a reading.

## Properties

### fields

> `readonly` **fields**: readonly [`ObservationField`](/docs/api/interfaces/ObservationField)[]

Defined in: [src/answer-validation/verification/observation/types.ts:46](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L46)

***

### revision

> `readonly` **revision**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:45](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L45)

***

### task

> `readonly` **task**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:44](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L44)

## Methods

### allowed()

> **allowed**(`tool`, `occurrence?`): `boolean`

Defined in: [src/answer-validation/verification/observation/types.ts:48](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L48)

Check this run's grant and, if supplied, the exact tool occurrence.

#### Parameters

##### tool

`string`

##### occurrence?

`string`

#### Returns

`boolean`

***

### read()

> **read**(`tool`, `occurrence`, `signal`): [`ObservationReceipt`](/docs/api/interfaces/ObservationReceipt) \| `Promise`\<[`ObservationReceipt`](/docs/api/interfaces/ObservationReceipt) \| `undefined`\> \| `undefined`

Defined in: [src/answer-validation/verification/observation/types.ts:50](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L50)

Return a bounded receipt under that same grant. Called at most once per source per validation.

#### Parameters

##### tool

`string`

##### occurrence

`string`

##### signal

`AbortSignal`

#### Returns

[`ObservationReceipt`](/docs/api/interfaces/ObservationReceipt) \| `Promise`\<[`ObservationReceipt`](/docs/api/interfaces/ObservationReceipt) \| `undefined`\> \| `undefined`
