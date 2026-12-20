---
title: FindingInvestigation
---

# Interface: FindingInvestigation

Defined in: [src/answer-validation/discovery/investigation/types.ts:57](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L57)

## Methods

### bind()

> **bind**(`request`): [`InvestigationBasis`](/docs/api/interfaces/InvestigationBasis)

Defined in: [src/answer-validation/discovery/investigation/types.ts:59](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L59)

Supply approved roles and opaque occurrences before the first read.

#### Parameters

##### request

[`FindingRequest`](/docs/api/interfaces/FindingRequest)

#### Returns

[`InvestigationBasis`](/docs/api/interfaces/InvestigationBasis)

***

### current()

> **current**(`basis`): `boolean`

Defined in: [src/answer-validation/discovery/investigation/types.ts:61](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L61)

Check access and revision at use time. Must be synchronous.

#### Parameters

##### basis

[`InvestigationBasis`](/docs/api/interfaces/InvestigationBasis)

#### Returns

`boolean`

***

### retain()?

> `optional` **retain**(`review`): `void`

Defined in: [src/answer-validation/discovery/investigation/types.ts:63](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L63)

Host-only, per invocation. Never pass this capability to the model.

#### Parameters

##### review

[`FindingReview`](/docs/api/interfaces/FindingReview)

#### Returns

`void`
