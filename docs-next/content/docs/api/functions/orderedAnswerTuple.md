---
title: orderedAnswerTuple
---

# Function: orderedAnswerTuple()

> **orderedAnswerTuple**(`value`, `keys`): readonly `Json`[] \| `undefined`

Defined in: [src/answer-validation/structured/decode.ts:68](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/structured/decode.ts#L68)

Project a plain JSON object onto a host-declared, nonempty ordered list of
distinct keys for replay. Return a detached, frozen tuple or undefined on
missing, extra or unsafe data. Decode source text first to catch duplicate
keys and decimal precision already lost by ordinary JSON parsing.

## Parameters

### value

`unknown`

### keys

readonly `string`[]

## Returns

readonly `Json`[] \| `undefined`
