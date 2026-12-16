---
title: ToolFieldVerificationOptions
---

# Interface: ToolFieldVerificationOptions

Defined in: [src/answer-validation/verification/fields/index.ts:15](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L15)

Trusted field requirements for one structured response, fixed before the model answers.
Bind the reader to the current authorized run, tool occurrence and data revision.
It must return the exact values shown to the model. Reject stale or ambiguous data.
The library compares each field with what this reader returns. It does not compare
the reading with the tool result the run recorded: that agreement is the host's.
The synchronous grant check runs before reading and through final admission.

## Extends

- `Authority`

## Properties

### fields

> `readonly` **fields**: readonly `object`[]

Defined in: [src/answer-validation/verification/fields/index.ts:21](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L21)

One to 32 distinct non-sensitive top-level keys in replay order.
Name each requirement with a key and its kind, 'text', 'count' or 'measurement'.

***

### revision

> `readonly` **revision**: `string`

Defined in: [src/answer-validation/verification/fields/source.ts:20](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/source.ts#L20)

Change this when the data, access grant or meaning of the fields changes.

#### Inherited from

`Authority.revision`

***

### source

> `readonly` **source**: \{ `mode`: `"tool"`; `name`: `string`; \} \| \{ `mode`: `"parent"`; `occurrence`: `string`; \}

Defined in: [src/answer-validation/verification/fields/source.ts:22](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/source.ts#L22)

Select one successful named call here or authorize an exact parent call in a tool-free child.

#### Inherited from

`Authority.source`

***

### task

> `readonly` **task**: `string`

Defined in: [src/answer-validation/verification/fields/index.ts:17](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L17)

Stable, non-sensitive task ID used to pin the plan.

## Methods

### allowed()

> **allowed**(`occurrence?`): `boolean`

Defined in: [src/answer-validation/verification/fields/source.ts:24](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/source.ts#L24)

Recheck the current grant and the occurrence, when supplied. Return true synchronously.

#### Parameters

##### occurrence?

`string`

#### Returns

`boolean`

#### Inherited from

`Authority.allowed`

***

### read()

> **read**(`occurrence`, `signal`): \{ `occurrence`: `string`; `revision`: `string`; `values`: `Readonly`\<`Record`\<`string`, `unknown`\>\>; \} \| `Promise`\<\{ `occurrence`: `string`; `revision`: `string`; `values`: `Readonly`\<`Record`\<`string`, `unknown`\>\>; \} \| `undefined`\> \| `undefined`

Defined in: [src/answer-validation/verification/fields/source.ts:28](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/source.ts#L28)

Read the current call's projected values once per validation. Honor cancellation and
return undefined when unavailable. Keep the values within 128 KiB of JSON.

#### Parameters

##### occurrence

`string`

##### signal

`AbortSignal`

#### Returns

\{ `occurrence`: `string`; `revision`: `string`; `values`: `Readonly`\<`Record`\<`string`, `unknown`\>\>; \} \| `Promise`\<\{ `occurrence`: `string`; `revision`: `string`; `values`: `Readonly`\<`Record`\<`string`, `unknown`\>\>; \} \| `undefined`\> \| `undefined`

#### Inherited from

`Authority.read`
