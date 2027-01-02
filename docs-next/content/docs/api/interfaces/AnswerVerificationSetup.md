---
title: AnswerVerificationSetup<T>
---

# Interface: AnswerVerificationSetup\<T\>

Defined in: [src/answer-validation/verification/types.ts:48](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L48)

Host policy for a single structured answer. Use non-sensitive identifiers and reason codes.
Change revision whenever the evidence, authority or comparison semantics change.
A route matches task, kind, scope and contract exactly. Missing evidence stays unverified.
Authorization and admission must return true synchronously. Check the occurrence when present.

## Type Parameters

### T

`T` = `unknown`

## Properties

### base?

> `readonly` `optional` **base?**: [`AnswerValidationOptions`](/docs/api/interfaces/AnswerValidationOptions)\<`T`\>

Defined in: [src/answer-validation/verification/types.ts:61](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L61)

***

### closed?

> `readonly` `optional` **closed?**: `boolean`

Defined in: [src/answer-validation/verification/types.ts:68](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L68)

When true, a top-level answer field that no obligation names and no base check
compared leaves the report unverified (`undeclared-field`), so an answer carrying
unchecked content cannot read as verified. Only a check on the whole field counts:
its path is exactly `/<field>`. An answer that is not a plain object is unverified.
Default false.

***

### obligations

> `readonly` **obligations**: readonly `Obligation`[]

Defined in: [src/answer-validation/verification/types.ts:51](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L51)

***

### revision

> `readonly` **revision**: `string`

Defined in: [src/answer-validation/verification/types.ts:50](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L50)

***

### routes

> `readonly` **routes**: readonly `Route`[]

Defined in: [src/answer-validation/verification/types.ts:52](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L52)

***

### task

> `readonly` **task**: `string`

Defined in: [src/answer-validation/verification/types.ts:49](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L49)

***

### verifiers

> `readonly` **verifiers**: readonly `Verifier`[]

Defined in: [src/answer-validation/verification/types.ts:53](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L53)

## Methods

### admit()

> **admit**(`input`, `proposed`): `boolean`

Defined in: [src/answer-validation/verification/types.ts:60](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L60)

#### Parameters

##### input

`Comparison`

##### proposed

`Decision`

#### Returns

`boolean`

***

### allowed()

> **allowed**(`obligation`, `occurrence?`): `boolean`

Defined in: [src/answer-validation/verification/types.ts:55](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L55)

Host authority remains independent of a verifier's proposed result.

#### Parameters

##### obligation

`Obligation`

##### occurrence?

`string`

#### Returns

`boolean`

***

### read()

> **read**(`obligation`, `context`): `Witness` \| `Promise`\<`Witness` \| `undefined`\> \| `undefined`

Defined in: [src/answer-validation/verification/types.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L56)

#### Parameters

##### obligation

`Obligation`

##### context

[`AnswerValidationContext`](/docs/api/interfaces/AnswerValidationContext)

#### Returns

`Witness` \| `Promise`\<`Witness` \| `undefined`\> \| `undefined`
