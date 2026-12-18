---
title: TimeClaimOptions
---

# Interface: TimeClaimOptions

Defined in: [src/time/claim.ts:33](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L33)

Synchronous callbacks receive the same frozen binding on each attempt.
Its opaque id is the only field from the binding stored in the verdict.

## Extends

- [`TimeClaimBinding`](/docs/api/interfaces/TimeClaimBinding)

## Properties

### aggregation

> `readonly` **aggregation**: `string`

Defined in: [src/time/claim.ts:27](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L27)

#### Inherited from

[`TimeClaimBinding`](/docs/api/interfaces/TimeClaimBinding).[`aggregation`](/docs/api/interfaces/TimeClaimBinding#aggregation)

***

### allowed

> `readonly` **allowed**: (`call`, `binding`) => `boolean`

Defined in: [src/time/claim.ts:35](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L35)

Confirm current access and this exact occurrence's binding to the declared measurement.

#### Parameters

##### call

[`TimeClaimOccurrence`](/docs/api/interfaces/TimeClaimOccurrence)

##### binding

[`TimeClaimBinding`](/docs/api/interfaces/TimeClaimBinding)

#### Returns

`boolean`

***

### id

> `readonly` **id**: `string`

Defined in: [src/time/claim.ts:22](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L22)

Stable non-sensitive identifier for this claim in the assessment and check event.

#### Inherited from

[`TimeClaimBinding`](/docs/api/interfaces/TimeClaimBinding).[`id`](/docs/api/interfaces/TimeClaimBinding#id)

***

### metric

> `readonly` **metric**: `string`

Defined in: [src/time/claim.ts:25](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L25)

#### Inherited from

[`TimeClaimBinding`](/docs/api/interfaces/TimeClaimBinding).[`metric`](/docs/api/interfaces/TimeClaimBinding#metric)

***

### read

> `readonly` **read**: (`draft`, `binding`) => [`TimeClaimProjection`](/docs/api/interfaces/TimeClaimProjection) \| `null` \| `undefined`

Defined in: [src/time/claim.ts:37](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L37)

Project only this same claim. Return null for explicit absence or undefined for unrecognized wording.

#### Parameters

##### draft

`string`

##### binding

[`TimeClaimBinding`](/docs/api/interfaces/TimeClaimBinding)

#### Returns

[`TimeClaimProjection`](/docs/api/interfaces/TimeClaimProjection) \| `null` \| `undefined`

***

### revision

> `readonly` **revision**: `string`

Defined in: [src/time/claim.ts:28](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L28)

#### Inherited from

[`TimeClaimBinding`](/docs/api/interfaces/TimeClaimBinding).[`revision`](/docs/api/interfaces/TimeClaimBinding#revision)

***

### samples?

> `readonly` `optional` **samples?**: (`call`, `binding`) => [`TimeClaimRange`](/docs/api/interfaces/TimeClaimRange) \| `undefined`

Defined in: [src/time/claim.ts:42](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L42)

Supply when continuous observations are required. Unknown samples cannot establish them.

#### Parameters

##### call

[`TimeClaimOccurrence`](/docs/api/interfaces/TimeClaimOccurrence)

##### binding

[`TimeClaimBinding`](/docs/api/interfaces/TimeClaimBinding)

#### Returns

[`TimeClaimRange`](/docs/api/interfaces/TimeClaimRange) \| `undefined`

***

### subject

> `readonly` **subject**: `string`

Defined in: [src/time/claim.ts:24](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L24)

#### Inherited from

[`TimeClaimBinding`](/docs/api/interfaces/TimeClaimBinding).[`subject`](/docs/api/interfaces/TimeClaimBinding#subject)

***

### tool

> `readonly` **tool**: `string`

Defined in: [src/time/claim.ts:23](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L23)

#### Inherited from

[`TimeClaimBinding`](/docs/api/interfaces/TimeClaimBinding).[`tool`](/docs/api/interfaces/TimeClaimBinding#tool)

***

### unit

> `readonly` **unit**: `string`

Defined in: [src/time/claim.ts:26](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L26)

#### Inherited from

[`TimeClaimBinding`](/docs/api/interfaces/TimeClaimBinding).[`unit`](/docs/api/interfaces/TimeClaimBinding#unit)
