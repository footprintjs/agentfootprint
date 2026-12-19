---
title: ActionCorrectionResponse
---

# Interface: ActionCorrectionResponse

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:21](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L21)

Both parts must come from one original response. Omit correction for legacy prose.

## Properties

### answer

> `readonly` **answer**: `string`

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:22](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L22)

***

### correction?

> `readonly` `optional` **correction?**: `object`

Defined in: [src/answer-validation/correction/acknowledgmentTypes.ts:23](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/correction/acknowledgmentTypes.ts#L23)

#### action

> `readonly` **action**: `"retract"` \| `"stand_by"` \| `"unsure"`

#### claimId

> `readonly` **claimId**: `string`

#### correctedFacts

> `readonly` **correctedFacts**: `object`

null means unstated. The host must never substitute a recorded count.

##### correctedFacts.calls

> `readonly` **calls**: `number` \| `null`

##### correctedFacts.timeouts

> `readonly` **timeouts**: `number` \| `null`
