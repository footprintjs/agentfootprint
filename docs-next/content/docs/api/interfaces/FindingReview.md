---
title: FindingReview
---

# Interface: FindingReview

Defined in: [src/answer-validation/discovery/investigation/types.ts:44](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L44)

## Properties

### basis

> `readonly` **basis**: [`InvestigationBasis`](/docs/api/interfaces/InvestigationBasis)

Defined in: [src/answer-validation/discovery/investigation/types.ts:47](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L47)

***

### pin

> `readonly` **pin**: [`FindingProofPin`](/docs/api/interfaces/FindingProofPin)

Defined in: [src/answer-validation/discovery/investigation/types.ts:46](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L46)

Only a pin. The associated proof remains in the host store.

## Methods

### check()

> **check**(`draft`): `Promise`\<\{ `investigation?`: [`InvestigationTrace`](/docs/api/interfaces/InvestigationTrace); `note?`: `"match-recorded"` \| `"complete-negative"` \| `"incomplete-coverage"`; `revisit?`: `"result"` \| `"coverage"` \| `"target"` \| `"goal"`; `route`: `"supported"` \| `"unresolved"` \| `"withheld"` \| `"revise"`; \}\>

Defined in: [src/answer-validation/discovery/investigation/types.ts:49](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/investigation/types.ts#L49)

One initial draft and at most one distinct replacement. No business reads.

#### Parameters

##### draft

[`FindingDraft`](/docs/api/interfaces/FindingDraft)

#### Returns

`Promise`\<\{ `investigation?`: [`InvestigationTrace`](/docs/api/interfaces/InvestigationTrace); `note?`: `"match-recorded"` \| `"complete-negative"` \| `"incomplete-coverage"`; `revisit?`: `"result"` \| `"coverage"` \| `"target"` \| `"goal"`; `route`: `"supported"` \| `"unresolved"` \| `"withheld"` \| `"revise"`; \}\>
