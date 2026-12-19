---
title: RequestedFactExplanation
---

# Interface: RequestedFactExplanation

Defined in: [src/answer-validation/explanation/facts.ts:25](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L25)

One display decision. A field's support never grants the whole answer Known.

## Properties

### checkIndex?

> `readonly` `optional` **checkIndex?**: `number`

Defined in: [src/answer-validation/explanation/facts.ts:32](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L32)

Zero-based comparison in this report, when available.

***

### lookup?

> `readonly` `optional` **lookup?**: `"unavailable"` \| `"returned"` \| `"failed"` \| `"no-lookup"` \| `"not-run"` \| `"no-match"`

Defined in: [src/answer-validation/explanation/facts.ts:29](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L29)

***

### status

> `readonly` **status**: `"unknown"` \| `"unverified"` \| `"supported"` \| `"omitted"` \| `"contradiction"`

Defined in: [src/answer-validation/explanation/facts.ts:26](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L26)

***

### text

> `readonly` **text**: `string`

Defined in: [src/answer-validation/explanation/facts.ts:34](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L34)

Plain text composed without the model's explanation or any diagnostic message.

***

### time?

> `readonly` `optional` **time?**: `"unknown"` \| `"supported"` \| `"contradiction"`

Defined in: [src/answer-validation/explanation/facts.ts:30](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L30)

***

### valueShown

> `readonly` **valueShown**: `boolean`

Defined in: [src/answer-validation/explanation/facts.ts:28](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L28)

True only when the text includes the supported number or boolean.
