---
title: FindingReport
---

# Interface: FindingReport

Defined in: [src/answer-validation/discovery/types.ts:77](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L77)

## Properties

### cost

> `readonly` **cost**: `number`

Defined in: [src/answer-validation/discovery/types.ts:84](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L84)

***

### delivery

> `readonly` **delivery**: `"withheld"` \| `"review"` \| `"verified"`

Defined in: [src/answer-validation/discovery/types.ts:78](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L78)

***

### fields

> `readonly` **fields**: readonly [`FindingField`](/docs/api/interfaces/FindingField)[]

Defined in: [src/answer-validation/discovery/types.ts:80](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L80)

The complete safe projection, never an unverified draft.

***

### proofs

> `readonly` **proofs**: readonly [`SavedFindingProof`](/docs/api/interfaces/SavedFindingProof)[]

Defined in: [src/answer-validation/discovery/types.ts:82](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L82)

Private host storage only. Do not pass to the model or concatenate into chat.

***

### reads

> `readonly` **reads**: `number`

Defined in: [src/answer-validation/discovery/types.ts:83](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L83)
