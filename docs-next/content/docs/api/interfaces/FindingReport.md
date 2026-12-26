---
title: FindingReport
---

# Interface: FindingReport

Defined in: [src/answer-validation/discovery/types.ts:143](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L143)

## Properties

### cost

> `readonly` **cost**: `number`

Defined in: [src/answer-validation/discovery/types.ts:150](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L150)

***

### delivery

> `readonly` **delivery**: `"withheld"` \| `"review"` \| `"verified"`

Defined in: [src/answer-validation/discovery/types.ts:144](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L144)

***

### fields

> `readonly` **fields**: readonly [`FindingField`](/docs/api/interfaces/FindingField)[]

Defined in: [src/answer-validation/discovery/types.ts:146](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L146)

The complete safe projection, never an unverified draft.

***

### proofs

> `readonly` **proofs**: readonly [`SavedFindingProof`](/docs/api/interfaces/SavedFindingProof)[]

Defined in: [src/answer-validation/discovery/types.ts:148](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L148)

Private host storage only. Do not pass to the model or concatenate into chat.

***

### reads

> `readonly` **reads**: `number`

Defined in: [src/answer-validation/discovery/types.ts:149](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/types.ts#L149)
