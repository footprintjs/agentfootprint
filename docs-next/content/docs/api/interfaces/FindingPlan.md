---
title: FindingPlan
---

# Interface: FindingPlan

Defined in: [src/answer-validation/discovery/types.ts:101](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L101)

## Properties

### budget

> `readonly` **budget**: `object`

Defined in: [src/answer-validation/discovery/types.ts:104](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L104)

#### cost

> `readonly` **cost**: `number`

#### deadlineMs

> `readonly` **deadlineMs**: `number`

#### reads

> `readonly` **reads**: `number`

***

### delivery?

> `readonly` `optional` **delivery?**: `"review"` \| `"strict"`

Defined in: [src/answer-validation/discovery/types.ts:109](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L109)

Review retains safe partials. Strict withholds all fields on any unresolved fact.

***

### finders

> `readonly` **finders**: readonly [`FinderSpec`](/docs/api/interfaces/FinderSpec)[]

Defined in: [src/answer-validation/discovery/types.ts:103](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L103)

***

### recovery?

> `readonly` `optional` **recovery?**: readonly [`FindingAction`](/docs/api/type-aliases/FindingAction)[]

Defined in: [src/answer-validation/discovery/types.ts:106](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L106)

No extra reads by default. At most one approved follow-up per requested fact.

***

### recoveryOverrides?

> `readonly` `optional` **recoveryOverrides?**: readonly [`RecoveryOverride`](/docs/api/interfaces/RecoveryOverride)[]

Defined in: [src/answer-validation/discovery/types.ts:107](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L107)

***

### requests

> `readonly` **requests**: readonly [`FindingRequest`](/docs/api/interfaces/FindingRequest)[]

Defined in: [src/answer-validation/discovery/types.ts:102](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L102)
