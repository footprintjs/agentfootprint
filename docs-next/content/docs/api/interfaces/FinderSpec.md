---
title: FinderSpec
---

# Interface: FinderSpec

Defined in: [src/answer-validation/discovery/policy/types.ts:33](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L33)

Metadata only. The host retains the executable route and rechecks access before each read.

## Extends

- `FindingContract`

## Properties

### id

> `readonly` **id**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:34](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L34)

***

### intent

> `readonly` **intent**: `"existence"` \| `"measurement"`

Defined in: [src/answer-validation/discovery/policy/types.ts:9](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L9)

#### Inherited from

`FindingContract.intent`

***

### metric

> `readonly` **metric**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:8](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L8)

#### Inherited from

`FindingContract.metric`

***

### predicate

> `readonly` **predicate**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:12](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L12)

#### Inherited from

`FindingContract.predicate`

***

### priority

> `readonly` **priority**: `number`

Defined in: [src/answer-validation/discovery/policy/types.ts:37](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L37)

Greatest priority wins among exact matches. A tie remains unresolved.

***

### revision

> `readonly` **revision**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:10](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L10)

#### Inherited from

`FindingContract.revision`

***

### scopes

> `readonly` **scopes**: readonly `string`[]

Defined in: [src/answer-validation/discovery/policy/types.ts:18](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L18)

Required places in request order. Use names the question supplied or the app
authorized for display. A finder reads at most two places per fact, so three
or more required scopes can never establish `absent-in-scope`.

#### Inherited from

`FindingContract.scopes`

***

### task

> `readonly` **task**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:5](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L5)

#### Inherited from

`FindingContract.task`

***

### tool

> `readonly` **tool**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:35](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L35)

***

### unit

> `readonly` **unit**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:11](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L11)

#### Inherited from

`FindingContract.unit`

***

### version

> `readonly` **version**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:7](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L7)

The required finder version. No fallback across versions.

#### Inherited from

`FindingContract.version`
