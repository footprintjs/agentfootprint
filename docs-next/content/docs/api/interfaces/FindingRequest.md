---
title: FindingRequest
---

# Interface: FindingRequest

Defined in: [src/answer-validation/discovery/policy/types.ts:22](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L22)

A single fact pinned before discovery. Only the host can establish its origin.

## Extends

- `FindingContract`

## Properties

### id

> `readonly` **id**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:23](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L23)

***

### intent

> `readonly` **intent**: `"existence"` \| `"measurement"`

Defined in: [src/answer-validation/discovery/policy/types.ts:9](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L9)

#### Inherited from

`FindingContract.intent`

***

### maxAgeMs?

> `readonly` `optional` **maxAgeMs?**: `number`

Defined in: [src/answer-validation/discovery/policy/types.ts:29](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L29)

Maximum age of the source snapshot at the pinned clock.

***

### metric

> `readonly` **metric**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:8](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L8)

#### Inherited from

`FindingContract.metric`

***

### origin

> `readonly` **origin**: `"app"` \| `"user-confirmed"` \| `"model-proposed"`

Defined in: [src/answer-validation/discovery/policy/types.ts:24](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L24)

***

### predicate

> `readonly` **predicate**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:12](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L12)

#### Inherited from

`FindingContract.predicate`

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

### subject

> `readonly` **subject**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:25](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L25)

***

### task

> `readonly` **task**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:5](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L5)

#### Inherited from

`FindingContract.task`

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

***

### window

> `readonly` **window**: `object`

Defined in: [src/answer-validation/discovery/policy/types.ts:27](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L27)

Half-open requested interval, in Unix milliseconds.

#### end

> `readonly` **end**: `number`

#### start

> `readonly` **start**: `number`
