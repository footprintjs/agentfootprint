---
title: FindingPlan
---

# Interface: FindingPlan

Defined in: [src/answer-validation/discovery/types.ts:46](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L46)

## Properties

### budget

> `readonly` **budget**: `object`

Defined in: [src/answer-validation/discovery/types.ts:49](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L49)

#### cost

> `readonly` **cost**: `number`

#### deadlineMs

> `readonly` **deadlineMs**: `number`

#### reads

> `readonly` **reads**: `number`

***

### delivery?

> `readonly` `optional` **delivery?**: `"review"` \| `"strict"`

Defined in: [src/answer-validation/discovery/types.ts:53](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L53)

Review retains safe partials. Strict withholds all fields on any unresolved fact.

***

### finders

> `readonly` **finders**: readonly [`FinderSpec`](/docs/api/interfaces/FinderSpec)[]

Defined in: [src/answer-validation/discovery/types.ts:48](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L48)

***

### recovery?

> `readonly` `optional` **recovery?**: readonly [`FindingAction`](/docs/api/type-aliases/FindingAction)[]

Defined in: [src/answer-validation/discovery/types.ts:51](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L51)

No extra reads by default. At most one approved follow-up per requested fact.

***

### requests

> `readonly` **requests**: readonly [`FindingRequest`](/docs/api/interfaces/FindingRequest)[]

Defined in: [src/answer-validation/discovery/types.ts:47](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L47)
