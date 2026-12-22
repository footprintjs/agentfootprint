---
title: FindingReceipt
---

# Interface: FindingReceipt

Defined in: [src/answer-validation/discovery/policy/types.ts:53](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L53)

Trusted projection of one executed read. Every field describes the effective search.

## Properties

### authorized

> `readonly` **authorized**: `boolean`

Defined in: [src/answer-validation/discovery/policy/types.ts:65](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L65)

***

### complete?

> `readonly` `optional` **complete?**: `boolean`

Defined in: [src/answer-validation/discovery/policy/types.ts:75](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L75)

***

### conflict?

> `readonly` `optional` **conflict?**: `boolean`

Defined in: [src/answer-validation/discovery/policy/types.ts:77](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L77)

***

### examined?

> `readonly` `optional` **examined?**: `number`

Defined in: [src/answer-validation/discovery/policy/types.ts:72](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L72)

Counts share a single basis, such as distinct intervals. Omission never means zero.

***

### gaps?

> `readonly` `optional` **gaps?**: `boolean`

Defined in: [src/answer-validation/discovery/policy/types.ts:76](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L76)

***

### identity

> `readonly` **identity**: `"unresolved"` \| `"bound"` \| `"ambiguous"`

Defined in: [src/answer-validation/discovery/policy/types.ts:66](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L66)

***

### matches?

> `readonly` `optional` **matches?**: `number`

Defined in: [src/answer-validation/discovery/policy/types.ts:73](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L73)

***

### metric

> `readonly` **metric**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:57](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L57)

***

### negative?

> `readonly` `optional` **negative?**: `object`

Defined in: [src/answer-validation/discovery/policy/types.ts:79](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L79)

The typed negative check for this occurrence and predicate, from the trusted run.

#### code

> `readonly` **code**: `string`

#### disposition

> `readonly` **disposition**: `"not-applicable"` \| `"checked-fail"` \| `"unreachable"`

#### id

> `readonly` **id**: `string`

#### index

> `readonly` **index**: `number`

#### kind

> `readonly` **kind**: `"unknown"` \| `"none"` \| `"not-found"` \| `"complete"`

#### notes?

> `readonly` `optional` **notes?**: readonly `"absence-kind-normalized"`[]

Audit-only: none/not-found was normalized over an explicitly declared absence.

#### path

> `readonly` **path**: `string`

#### results

> `readonly` **results**: readonly `string`[]

#### staleSince?

> `readonly` `optional` **staleSince?**: `object`

On a `'stale-turn'` check: the turn the cited result was read on, and when
 the read ran (the library's own clock), when it was recorded.

##### staleSince.readAt?

> `readonly` `optional` **readAt?**: `string`

##### staleSince.turn

> `readonly` **turn**: `number`

#### tools

> `readonly` **tools**: readonly `string`[]

***

### observedAt?

> `readonly` `optional` **observedAt?**: `number`

Defined in: [src/answer-validation/discovery/policy/types.ts:70](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L70)

Source snapshot time in Unix milliseconds.

***

### occurrence

> `readonly` **occurrence**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:63](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L63)

Library-minted result identity. Never a provider call id or an array index.

***

### outcome

> `readonly` **outcome**: `"returned"` \| `"failed"`

Defined in: [src/answer-validation/discovery/policy/types.ts:67](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L67)

***

### predicate

> `readonly` **predicate**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:59](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L59)

***

### requestId

> `readonly` **requestId**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:54](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L54)

***

### revision

> `readonly` **revision**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:60](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L60)

***

### scope

> `readonly` **scope**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:55](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L55)

***

### subject

> `readonly` **subject**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L56)

***

### tool

> `readonly` **tool**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:64](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L64)

***

### transient?

> `readonly` `optional` **transient?**: `boolean`

Defined in: [src/answer-validation/discovery/policy/types.ts:68](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L68)

***

### unit

> `readonly` **unit**: `string`

Defined in: [src/answer-validation/discovery/policy/types.ts:58](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L58)

***

### usable?

> `readonly` `optional` **usable?**: `number`

Defined in: [src/answer-validation/discovery/policy/types.ts:74](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L74)

***

### window

> `readonly` **window**: `object`

Defined in: [src/answer-validation/discovery/policy/types.ts:61](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/types.ts#L61)

#### end

> `readonly` **end**: `number`

#### start

> `readonly` **start**: `number`
