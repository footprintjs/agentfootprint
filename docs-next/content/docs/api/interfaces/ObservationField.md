---
title: ObservationField
---

# Interface: ObservationField

Defined in: [src/answer-validation/verification/observation/types.ts:4](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L4)

One top-level scalar. The host defines the exact subject, unit and observation or forecast interval.

## Properties

### compare?

> `readonly` `optional` **compare?**: `object`

Defined in: [src/answer-validation/verification/observation/types.ts:17](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L17)

Compare a second named source for this same subject, unit, field and period.

#### policy

> `readonly` **policy**: `"primary"` \| `"agreement"`

#### tool

> `readonly` **tool**: `string`

***

### freshness?

> `readonly` `optional` **freshness?**: `object`

Defined in: [src/answer-validation/verification/observation/types.ts:15](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L15)

Trusted clock and inclusive maximum age in milliseconds.

#### asOfMs

> `readonly` **asOfMs**: `number`

#### maxAgeMs

> `readonly` **maxAgeMs**: `number`

***

### historicalOccurrence?

> `readonly` `optional` **historicalOccurrence?**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:11](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L11)

Tool-free recall only. Pin a unique historical occurrence under this grant.

***

### key

> `readonly` **key**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:5](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L5)

***

### scope

> `readonly` **scope**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:8](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L8)

***

### snapshot?

> `readonly` `optional` **snapshot?**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:13](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L13)

Require this particular shared snapshot only when the task calls for one.

***

### subject

> `readonly` **subject**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:6](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L6)

***

### tool

> `readonly` **tool**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:9](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L9)

***

### unit

> `readonly` **unit**: `string`

Defined in: [src/answer-validation/verification/observation/types.ts:7](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/types.ts#L7)
