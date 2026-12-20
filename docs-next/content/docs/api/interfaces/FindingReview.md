---
title: FindingReview
---

# Interface: FindingReview

Defined in: [src/answer-validation/discovery/investigation/types.ts:82](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L82)

## Properties

### basis

> `readonly` **basis**: [`InvestigationBasis`](/docs/api/interfaces/InvestigationBasis)

Defined in: [src/answer-validation/discovery/investigation/types.ts:85](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L85)

***

### pin

> `readonly` **pin**: [`FindingProofPin`](/docs/api/interfaces/FindingProofPin)

Defined in: [src/answer-validation/discovery/investigation/types.ts:84](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L84)

Only a pin. The associated proof remains in the host store.

## Methods

### check()

> **check**(`draft`): `Promise`\<\{ `investigation?`: [`InvestigationTrace`](/docs/api/interfaces/InvestigationTrace); `note?`: `"match-recorded"` \| `"complete-negative"` \| `"incomplete-coverage"`; `revisit?`: `"result"` \| `"coverage"` \| `"target"` \| `"goal"`; `route`: `"supported"` \| `"unresolved"` \| `"withheld"` \| `"revise"`; \}\>

Defined in: [src/answer-validation/discovery/investigation/types.ts:89](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L89)

One initial draft and at most one distinct replacement. No business reads.

#### Parameters

##### draft

[`FindingDraft`](/docs/api/interfaces/FindingDraft)

#### Returns

`Promise`\<\{ `investigation?`: [`InvestigationTrace`](/docs/api/interfaces/InvestigationTrace); `note?`: `"match-recorded"` \| `"complete-negative"` \| `"incomplete-coverage"`; `revisit?`: `"result"` \| `"coverage"` \| `"target"` \| `"goal"`; `route`: `"supported"` \| `"unresolved"` \| `"withheld"` \| `"revise"`; \}\>

***

### checkWithRecord()?

> `optional` **checkWithRecord**(`draft`): `Promise`\<[`FindingReviewRecord`](/docs/api/interfaces/FindingReviewRecord)\>

Defined in: [src/answer-validation/discovery/investigation/types.ts:87](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L87)

Alternative to check. Both methods share the same single replacement and deadline.

#### Parameters

##### draft

[`FindingDraft`](/docs/api/interfaces/FindingDraft)

#### Returns

`Promise`\<[`FindingReviewRecord`](/docs/api/interfaces/FindingReviewRecord)\>
