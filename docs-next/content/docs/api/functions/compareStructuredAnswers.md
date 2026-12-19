---
title: compareStructuredAnswers
---

# Function: compareStructuredAnswers()

> **compareStructuredAnswers**(`before`, `after`, `options?`): `"unknown"` \| `"identical"` \| `"text-only"` \| `"changed"`

Defined in: [src/answer-validation/structured/decode.ts:44](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/structured/decode.ts#L44)

Compare two raw answers under the same admission rules. Object member order
and formatting are text-only differences. Changed types, values, array order
or field presence count as changes. Even identical refused texts are unknown.

## Parameters

### before

`string`

### after

`string`

### options?

#### allowJsonFence?

`boolean`

## Returns

`"unknown"` \| `"identical"` \| `"text-only"` \| `"changed"`
