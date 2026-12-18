---
title: TimeClaimDecision
---

# Interface: TimeClaimDecision

Defined in: [src/time/claim.ts:49](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L49)

An interval comparison, never a certification of the reading or the whole answer.

## Extends

- `Partial`\<[`TimeClaimOccurrence`](/docs/api/interfaces/TimeClaimOccurrence)\>

## Properties

### asked?

> `readonly` `optional` **asked?**: [`TimeClaimRange`](/docs/api/interfaces/TimeClaimRange)

Defined in: [src/time/claim.ts:53](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L53)

***

### callOccurrenceKey?

> `readonly` `optional` **callOccurrenceKey?**: readonly \[`number`, `number`, `number`, `number`, `number`\]

Defined in: [src/time/claim.ts:16](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L16)

#### Inherited from

[`TimeClaimOccurrence`](/docs/api/interfaces/TimeClaimOccurrence).[`callOccurrenceKey`](/docs/api/interfaces/TimeClaimOccurrence#calloccurrencekey)

***

### claimed?

> `readonly` `optional` **claimed?**: [`TimeClaimRange`](/docs/api/interfaces/TimeClaimRange)

Defined in: [src/time/claim.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L56)

***

### held?

> `readonly` `optional` **held?**: [`TimeClaimRange`](/docs/api/interfaces/TimeClaimRange)

Defined in: [src/time/claim.ts:55](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L55)

***

### id

> `readonly` **id**: `string`

Defined in: [src/time/claim.ts:50](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L50)

***

### line?

> `readonly` `optional` **line?**: `string`

Defined in: [src/time/claim.ts:58](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L58)

***

### read?

> `readonly` `optional` **read?**: [`TimeClaimRange`](/docs/api/interfaces/TimeClaimRange)

Defined in: [src/time/claim.ts:54](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L54)

***

### reason

> `readonly` **reason**: `string`

Defined in: [src/time/claim.ts:52](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L52)

***

### repair?

> `readonly` `optional` **repair?**: `"repaired"` \| `"removed"` \| `"unresolved"` \| `"unconfirmed"`

Defined in: [src/time/claim.ts:59](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L59)

***

### samples?

> `readonly` `optional` **samples?**: [`TimeClaimRange`](/docs/api/interfaces/TimeClaimRange)

Defined in: [src/time/claim.ts:57](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L57)

***

### status

> `readonly` **status**: `"supported"` \| `"overclaim"` \| `"not-checked"`

Defined in: [src/time/claim.ts:51](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L51)

***

### toolCallId?

> `readonly` `optional` **toolCallId?**: `string`

Defined in: [src/time/claim.ts:15](https://github.com/footprintjs/agentfootprint/blob/main/src/time/claim.ts#L15)

#### Inherited from

[`TimeClaimOccurrence`](/docs/api/interfaces/TimeClaimOccurrence).[`toolCallId`](/docs/api/interfaces/TimeClaimOccurrence#toolcallid)
