---
title: VerificationPlan<T>
---

# Type Alias: VerificationPlan\<T\>

> **VerificationPlan**\<`T`\> = \{ `goals`: readonly `string`[]; `kind`: `"ask"`; `reason`: `"confirm-list"` \| `"unknown-goal"` \| `"unknown-question"`; \} \| \{ `goals`: readonly `string`[]; `kind`: `"ready"`; `setup`: [`AnswerVerificationSetup`](/docs/api/interfaces/AnswerVerificationSetup)\<`T`\>; `source`: `"app"` \| `"user-confirmed"`; \}

Defined in: [src/answer-validation/verification/planner/index.ts:26](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/verification/planner/index.ts#L26)

A clarification cannot be passed to the builder. Confirm the whole list on a fresh request.

## Type Parameters

### T

`T` = `unknown`
