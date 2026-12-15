---
title: toolFieldVerification
---

# Function: toolFieldVerification()

> **toolFieldVerification**\<`T`\>(`options`): [`AnswerVerificationSetup`](/docs/api/interfaces/AnswerVerificationSetup)\<`T`\>

Defined in: [src/answer-validation/verification/fields/index.ts:56](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L56)

Construct a native answer verification plan for one scoped tool result.
Each field routes to an exact text, nonnegative safe count or finite number check.
Supply one successful tool call by name, or an authorized parent occurrence for a
tool-free child. Each validation reads one bounded snapshot from the host.
Missing claims, incomplete histories and unavailable evidence cannot pass.
This observes by default. Inspect the report before displaying the result or pass
`{ ...plan, base: yourValidationPolicy }` to `.answerVerification()` for enforcement.
Project your schema to the declared fields. Other fields receive no comparison.

## Type Parameters

### T

`T` = `unknown`

## Parameters

### options

[`ToolFieldVerificationOptions`](/docs/api/interfaces/ToolFieldVerificationOptions)

## Returns

[`AnswerVerificationSetup`](/docs/api/interfaces/AnswerVerificationSetup)\<`T`\>
