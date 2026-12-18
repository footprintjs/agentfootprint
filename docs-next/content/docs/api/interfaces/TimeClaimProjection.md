---
title: TimeClaimProjection
---

# Interface: TimeClaimProjection

Defined in: [src/time/claim.ts:8](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L8)

A host's typed reading of the actual answer, not a forecast of what it should say.

## Extends

- [`TimeClaimRange`](/docs/api/interfaces/TimeClaimRange)

## Properties

### durationStart?

> `readonly` `optional` **durationStart?**: `number`

Defined in: [src/time/claim.ts:10](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L10)

UTF-16 index of the duration numeral in the draft, only when stated explicitly.

***

### from

> `readonly` **from**: `string`

Defined in: [src/time/claim.ts:3](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L3)

#### Inherited from

[`TimeClaimRange`](/docs/api/interfaces/TimeClaimRange).[`from`](/docs/api/interfaces/TimeClaimRange#from)

***

### to

> `readonly` **to**: `string`

Defined in: [src/time/claim.ts:4](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L4)

#### Inherited from

[`TimeClaimRange`](/docs/api/interfaces/TimeClaimRange).[`to`](/docs/api/interfaces/TimeClaimRange#to)
