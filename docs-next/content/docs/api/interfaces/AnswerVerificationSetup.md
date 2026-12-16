---
title: AnswerVerificationSetup<T>
---

# Interface: AnswerVerificationSetup\<T\>

Defined in: [src/answer-validation/verification/types.ts:44](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L44)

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

Defined in: [src/answer-validation/verification/types.ts:57](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L57)

***

### closed?

> `readonly` `optional` **closed?**: `boolean`

Defined in: [src/answer-validation/verification/types.ts:64](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L64)

When true, a top-level answer field that no obligation names and no base check
compared leaves the report unverified (`undeclared-field`), so an answer carrying
unchecked content cannot read as verified. Only a check on the whole field counts:
its path is exactly `/<field>`. An answer that is not a plain object is unverified.
Default false.

***

### obligations

> `readonly` **obligations**: readonly `Obligation`[]

Defined in: [src/answer-validation/verification/types.ts:47](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L47)

***

### revision

> `readonly` **revision**: `string`

Defined in: [src/answer-validation/verification/types.ts:46](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L46)

***

### routes

> `readonly` **routes**: readonly `Route`[]

Defined in: [src/answer-validation/verification/types.ts:48](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L48)

***

### task

> `readonly` **task**: `string`

Defined in: [src/answer-validation/verification/types.ts:45](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L45)

***

### verifiers

> `readonly` **verifiers**: readonly `Verifier`[]

Defined in: [src/answer-validation/verification/types.ts:49](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L49)

## Methods

### admit()

> **admit**(`input`, `proposed`): `boolean`

Defined in: [src/answer-validation/verification/types.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L56)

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

Defined in: [src/answer-validation/verification/types.ts:51](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L51)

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

Defined in: [src/answer-validation/verification/types.ts:52](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/types.ts#L52)

#### Parameters

##### obligation

`Obligation`

##### context

[`AnswerValidationContext`](/docs/api/interfaces/AnswerValidationContext)

#### Returns

`Witness` \| `Promise`\<`Witness` \| `undefined`\> \| `undefined`
