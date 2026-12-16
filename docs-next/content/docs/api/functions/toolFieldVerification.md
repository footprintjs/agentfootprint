---
title: toolFieldVerification
---

# Function: toolFieldVerification()

> **toolFieldVerification**\<`T`\>(`options`): [`AnswerVerificationSetup`](/docs/api/interfaces/AnswerVerificationSetup)\<`T`\>

Defined in: [src/answer-validation/verification/fields/index.ts:60](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/fields/index.ts#L60)

Construct a native answer verification plan from the host's reading of one scoped tool call.
Each field routes to an exact text, nonnegative safe count or finite number check.
Supply one successful tool call by name, or an authorized parent occurrence for a
tool-free agent. In `parent` mode the run records no call, so the occurrence and
the reading rest on the host alone. Each validation reads one bounded snapshot.
Missing claims, incomplete histories and unavailable evidence cannot pass.
This observes by default. Inspect the report before displaying the result or pass
`{ ...plan, base: yourValidationPolicy }` to `.answerVerification()` for enforcement.
Project your schema to the declared fields. A top-level field that no requirement
names and no base check compared leaves the report unverified (`undeclared-field`).

## Type Parameters

### T

`T` = `unknown`

## Parameters

### options

[`ToolFieldVerificationOptions`](/docs/api/interfaces/ToolFieldVerificationOptions)

## Returns

[`AnswerVerificationSetup`](/docs/api/interfaces/AnswerVerificationSetup)\<`T`\>
