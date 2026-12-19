---
title: ActionAcknowledgmentField
---

# Interface: ActionAcknowledgmentField

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:54](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L54)

## Properties

### action

> `readonly` **action**: `"conflict"` \| `"retract"` \| `"stand_by"` \| `"unsure"` \| `"unrecognized"`

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:59](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L59)

***

### declared?

> `readonly` `optional` **declared?**: `"retract"` \| `"stand_by"` \| `"unsure"`

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:58](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L58)

Preserve any typed declaration even when the prose conflicts.

***

### field

> `readonly` **field**: `"calls"` \| `"timeouts"`

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:55](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L55)

***

### finding

> `readonly` **finding**: `"conflict"` \| `"confirmed"` \| `"contradiction"` \| `"uncertain"` \| `"unrecognized"` \| `"verified-retraction"` \| `"false-confession"` \| `"unverified-retraction"`

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:60](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L60)

***

### original

> `readonly` **original**: `Verdict`

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L56)

***

### replacement?

> `readonly` `optional` **replacement?**: `object`

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:70](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L70)

Independent of the original verdict and of any parser changes.

#### value

> `readonly` **value**: `number`

#### verdict

> `readonly` **verdict**: `Verdict`

***

### spans

> `readonly` **spans**: readonly `object`[]

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:72](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L72)

UTF-16 ranges [start,end) in the private, unmodified response.answer.
