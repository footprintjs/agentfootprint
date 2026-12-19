---
title: observationVerification
---

# Function: observationVerification()

> **observationVerification**\<`T`\>(`options`): [`AnswerVerificationSetup`](/docs/api/interfaces/AnswerVerificationSetup)\<`T`\>

Defined in: [src/answer-validation/verification/observation/plan.ts:68](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/observation/plan.ts#L68)

Build a closed, opt-in verification plan for scalar observations authenticated
by the host. Each value uses key:observation@1. A freshness limit adds
age.key:freshness@1 at the same answer path for requestedFacts.time.
Include a real enforcing base validator to withhold a nonpassing answer.
Make a fresh plan and revision for each run, grant or change of meaning.
A declared comparison needs one successful, authorized call to each tool.

## Type Parameters

### T

`T` = `unknown`

## Parameters

### options

[`ObservationVerificationOptions`](/docs/api/interfaces/ObservationVerificationOptions)

## Returns

[`AnswerVerificationSetup`](/docs/api/interfaces/AnswerVerificationSetup)\<`T`\>
