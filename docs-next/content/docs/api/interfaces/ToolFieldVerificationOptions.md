---
title: ToolFieldVerificationOptions
---

# Interface: ToolFieldVerificationOptions

Defined in: [src/answer-validation/verification/fields/index.ts:17](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L17)

Trusted field requirements for one structured response, fixed before the model answers.
Bind the reader to the current authorized run, tool occurrence and data revision.
By default the host supplies and vouches for all field values. With the
served projection, the reader supplies occurrence and revision only. Use
an empty values object. Field comparisons use the accepted tool message.
The synchronous grant check runs before reading and through final admission.

## Extends

- `Authority`

## Properties

### fields

> `readonly` **fields**: readonly `object`[]

Defined in: [src/answer-validation/verification/fields/index.ts:35](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L35)

One to 32 distinct non-sensitive top-level keys in replay order.
Name each requirement with a key and its kind, 'boolean', 'text', 'count' or 'measurement'.

***

### projection?

> `readonly` `optional` **projection?**: `"served"`

Defined in: [src/answer-validation/verification/fields/index.ts:20](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L20)

Opt into the actual compact JSON object submitted to the answering provider.
Only a fresh native tool call qualifies. No fallback to host-supplied values.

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

### target?

> `readonly` `optional` **target?**: `object`

Defined in: [src/answer-validation/verification/fields/index.ts:25](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L25)

With projection 'served', independently check a trusted request value
against an effective argument, the returned field and the proposed field.
Resolve the value before the run and change revision when it changes.
Uses three additional checks. This validates the answer after execution.

#### argument

> `readonly` **argument**: `string`

#### field

> `readonly` **field**: `string`

#### value

> `readonly` **value**: `string` \| `number`

***

### task

> `readonly` **task**: `string`

Defined in: [src/answer-validation/verification/fields/index.ts:31](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L31)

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

Defined in: [src/answer-validation/verification/fields/source.ts:30](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/source.ts#L30)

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

`Authority.read`
