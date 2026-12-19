---
title: VerificationCatalog<T>
---

# Interface: VerificationCatalog\<T\>

Defined in: [src/answer-validation/verification/planner/index.ts:6](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/planner/index.ts#L6)

The host owns this catalogue and the meaning of each whole-question shortcut.

## Type Parameters

### T

`T` = `unknown`

## Properties

### goals

> `readonly` **goals**: readonly `object`[]

Defined in: [src/answer-validation/verification/planner/index.ts:12](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/planner/index.ts#L12)

Include every required comparison, including age and provenance where appropriate.

***

### questions?

> `readonly` `optional` **questions?**: readonly `object`[]

Defined in: [src/answer-validation/verification/planner/index.ts:14](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/planner/index.ts#L14)

Exact questions in the host's narrow vocabulary. No substring matching.

***

### setup

> `readonly` **setup**: `Omit`\<[`AnswerVerificationSetup`](/docs/api/interfaces/AnswerVerificationSetup)\<`T`\>, `"closed"` \| `"obligations"`\> & `object`

Defined in: [src/answer-validation/verification/planner/index.ts:8](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/planner/index.ts#L8)

Existing setup. Its obligations are mandatory for every choice.

#### Type Declaration

##### obligations?

> `readonly` `optional` **obligations?**: readonly `Obligation`[]
