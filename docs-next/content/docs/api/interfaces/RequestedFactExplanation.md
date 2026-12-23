---
title: RequestedFactExplanation
---

# Interface: RequestedFactExplanation

Defined in: [src/answer-validation/explanation/facts.ts:30](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L30)

One display decision. A field's support never grants the whole answer Known.

## Properties

### checkIndex?

> `readonly` `optional` **checkIndex?**: `number`

Defined in: [src/answer-validation/explanation/facts.ts:37](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L37)

Zero-based comparison in this report, when available.

***

### lookup?

> `readonly` `optional` **lookup?**: `"returned"` \| `"unavailable"` \| `"failed"` \| `"no-lookup"` \| `"not-run"` \| `"no-match"`

Defined in: [src/answer-validation/explanation/facts.ts:34](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L34)

***

### status

> `readonly` **status**: `"unknown"` \| `"unverified"` \| `"supported"` \| `"omitted"` \| `"contradiction"`

Defined in: [src/answer-validation/explanation/facts.ts:31](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L31)

***

### text

> `readonly` **text**: `string`

Defined in: [src/answer-validation/explanation/facts.ts:39](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L39)

Plain text composed without the model's explanation or any diagnostic message.

***

### time?

> `readonly` `optional` **time?**: `"unknown"` \| `"supported"` \| `"contradiction"`

Defined in: [src/answer-validation/explanation/facts.ts:35](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L35)

***

### valueShown

> `readonly` **valueShown**: `boolean`

Defined in: [src/answer-validation/explanation/facts.ts:33](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/explanation/facts.ts#L33)

True only when the text includes the supported number or boolean.
