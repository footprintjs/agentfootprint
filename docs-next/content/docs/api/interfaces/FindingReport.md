---
title: FindingReport
---

# Interface: FindingReport

Defined in: [src/answer-validation/discovery/types.ts:132](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L132)

## Properties

### cost

> `readonly` **cost**: `number`

Defined in: [src/answer-validation/discovery/types.ts:139](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L139)

***

### delivery

> `readonly` **delivery**: `"withheld"` \| `"review"` \| `"verified"`

Defined in: [src/answer-validation/discovery/types.ts:133](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L133)

***

### fields

> `readonly` **fields**: readonly [`FindingField`](/docs/api/interfaces/FindingField)[]

Defined in: [src/answer-validation/discovery/types.ts:135](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L135)

The complete safe projection, never an unverified draft.

***

### proofs

> `readonly` **proofs**: readonly [`SavedFindingProof`](/docs/api/interfaces/SavedFindingProof)[]

Defined in: [src/answer-validation/discovery/types.ts:137](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L137)

Private host storage only. Do not pass to the model or concatenate into chat.

***

### reads

> `readonly` **reads**: `number`

Defined in: [src/answer-validation/discovery/types.ts:138](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L138)
