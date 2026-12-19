---
title: ExplainRequestedFactsOptions
---

# Interface: ExplainRequestedFactsOptions

Defined in: [src/answer-validation/explanation/facts.ts:14](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L14)

## Properties

### authorize

> `readonly` **authorize**: (`field`) => [`RequestedFactDisplay`](/docs/api/interfaces/RequestedFactDisplay) \| `undefined`

Defined in: [src/answer-validation/explanation/facts.ts:21](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L21)

Recheck permission and scope on each render, including on replay.
Return undefined to disclose nothing about this field.

#### Parameters

##### field

`string`

#### Returns

[`RequestedFactDisplay`](/docs/api/interfaces/RequestedFactDisplay) \| `undefined`

***

### content

> `readonly` **content**: `string` \| `undefined`

Defined in: [src/answer-validation/explanation/facts.ts:18](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L18)

The exact canonical JSON returned on success. Never supply a draft.

***

### report

> `readonly` **report**: [`AnswerValidationReport`](/docs/api/interfaces/AnswerValidationReport) \| `undefined`

Defined in: [src/answer-validation/explanation/facts.ts:16](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L16)

The final validation report from that same completed run.
