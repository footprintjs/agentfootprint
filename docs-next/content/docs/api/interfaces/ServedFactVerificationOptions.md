---
title: ServedFactVerificationOptions
---

# Interface: ServedFactVerificationOptions

Defined in: [src/answer-validation/verification/observation/types.ts:59](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L59)

Select one numeric facts[] column from a describedResult. The answer must carry entity and that column.
Use the same entity and field in .claims(). The reader attests occurrence and revision only.

## Extends

- `Pick`\<`Authority`, `"revision"` \| `"allowed"` \| `"read"`\>

## Properties

### argument

> `readonly` **argument**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:66](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L66)

Effective tool argument which carries the trusted entity.

***

### entity

> `readonly` **entity**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:64](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L64)

***

### field

> `readonly` **field**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:63](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L63)

***

### revision

> `readonly` **revision**: `string`

Defined in: [src/answer-validation/verification/fields/source.ts:21](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/source.ts#L21)

Change this when the data, access grant or meaning of the fields changes.

#### Inherited from

[`ToolFieldVerificationOptions`](/docs/api/interfaces/ToolFieldVerificationOptions).[`revision`](/docs/api/interfaces/ToolFieldVerificationOptions#revision)

***

### task

> `readonly` **task**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:61](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L61)

***

### tool

> `readonly` **tool**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:62](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L62)

## Methods

### allowed()

> **allowed**(`occurrence?`): `boolean`

Defined in: [src/answer-validation/verification/fields/source.ts:25](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/source.ts#L25)

Recheck the current grant and the occurrence, when supplied. Return true synchronously.

#### Parameters

##### occurrence?

`string`

#### Returns

`boolean`

#### Inherited from

[`ToolFieldVerificationOptions`](/docs/api/interfaces/ToolFieldVerificationOptions).[`allowed`](/docs/api/interfaces/ToolFieldVerificationOptions#allowed)

***

### read()

> **read**(`occurrence`, `signal`): \{ `occurrence`: `string`; `revision`: `string`; `values`: `Readonly`\<`Record`\<`string`, `unknown`\>\>; \} \| `Promise`\<\{ `occurrence`: `string`; `revision`: `string`; `values`: `Readonly`\<`Record`\<`string`, `unknown`\>\>; \} \| `undefined`\> \| `undefined`

Defined in: [src/answer-validation/verification/fields/source.ts:31](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/source.ts#L31)

Read the current call's projected values once per validation. Honor cancellation and
return undefined when unavailable. Keep the values within 128 KiB of JSON.
With projection 'served', confirm the authorized occurrence and revision
here. Pass an empty values object. The verifier ignores its contents.

#### Parameters

##### occurrence

`string`

##### signal

`AbortSignal`

#### Returns

\{ `occurrence`: `string`; `revision`: `string`; `values`: `Readonly`\<`Record`\<`string`, `unknown`\>\>; \} \| `Promise`\<\{ `occurrence`: `string`; `revision`: `string`; `values`: `Readonly`\<`Record`\<`string`, `unknown`\>\>; \} \| `undefined`\> \| `undefined`

#### Inherited from

[`ToolFieldVerificationOptions`](/docs/api/interfaces/ToolFieldVerificationOptions).[`read`](/docs/api/interfaces/ToolFieldVerificationOptions#read)
