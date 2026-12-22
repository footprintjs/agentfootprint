---
title: ToolFieldVerificationOptions
---

# Interface: ToolFieldVerificationOptions

Defined in: [src/answer-validation/verification/fields/index.ts:16](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L16)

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

> `readonly` **fields**: readonly (`object` & `object` \| `object` & `object` \| `object` & `object` & `object` \| `object` & `object` & `object` \| `object` & `object` & `object` \| `object` & `object` & `object`)[]

Defined in: [src/answer-validation/verification/fields/index.ts:39](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L39)

One to 32 distinct non-sensitive top-level keys in replay order.
A boolean or count must say where it comes from. Use `from: 'reading'`
for direct values, or `from: 'search'` with trusted `asked` arguments
for a tool that declares its search, or an exact list of place names
for a tool that lists coverage. Only supply approved display names.
`nothingFound` defaults to false for booleans and zero for counts.
Change revision whenever the confirmed question changes.

***

### projection?

> `readonly` `optional` **projection?**: `"served"`

Defined in: [src/answer-validation/verification/fields/index.ts:19](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L19)

Opt into the actual compact JSON object submitted to the answering provider.
Only a fresh native tool call qualifies. No fallback to host-supplied values.

***

### revision

> `readonly` **revision**: `string`

Defined in: [src/answer-validation/verification/fields/source.ts:21](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/source.ts#L21)

Change this when the data, access grant or meaning of the fields changes.

#### Inherited from

`Authority.revision`

***

### source

> `readonly` **source**: \{ `mode`: `"tool"`; `name`: `string`; \} \| \{ `mode`: `"parent"`; `occurrence`: `string`; \}

Defined in: [src/answer-validation/verification/fields/source.ts:23](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/source.ts#L23)

Select one successful named call here or authorize an exact parent call in a tool-free child.

#### Inherited from

`Authority.source`

***

### target?

> `readonly` `optional` **target?**: `object`

Defined in: [src/answer-validation/verification/fields/index.ts:24](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L24)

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

Defined in: [src/answer-validation/verification/fields/index.ts:30](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L30)

Stable, non-sensitive task ID used to pin the plan.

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

`Authority.allowed`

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

`Authority.read`
