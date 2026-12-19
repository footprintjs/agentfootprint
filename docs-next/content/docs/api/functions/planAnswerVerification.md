---
title: planAnswerVerification
---

# Function: planAnswerVerification()

> **planAnswerVerification**\<`T`\>(`catalog`, `request`): [`VerificationPlan`](/docs/api/type-aliases/VerificationPlan)\<`T`\>

Defined in: [src/answer-validation/verification/planner/index.ts:55](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/planner/index.ts#L55)

Select the required comparisons before an answer exists. Only a host-defined
whole request or a confirmed list may arm a plan. Pass the returned setup to
.answerVerification() so the ordinary route, permission and resume checks apply.

## Type Parameters

### T

`T`

## Parameters

### catalog

[`VerificationCatalog`](/docs/api/interfaces/VerificationCatalog)\<`T`\>

### request

[`VerificationRequest`](/docs/api/type-aliases/VerificationRequest)

## Returns

[`VerificationPlan`](/docs/api/type-aliases/VerificationPlan)\<`T`\>
