---
title: assessFinding
---

# Function: assessFinding()

> **assessFinding**(`input`, `current`, `now`): [`FindingAssessment`](/docs/api/interfaces/FindingAssessment)

Defined in: [src/answer-validation/discovery/policy/assess.ts:19](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/discovery/policy/assess.ts#L19)

Assess the current receipt for each required scope at a pinned Unix millisecond clock.
The host retains earlier attempts separately and binds each read to the chosen tool.
A match is readiness for answer verification. A negative holds only in the named scope.

## Parameters

### input

[`FindingRequest`](/docs/api/interfaces/FindingRequest)

### current

readonly [`FindingReceipt`](/docs/api/interfaces/FindingReceipt)[]

### now

`number`

## Returns

[`FindingAssessment`](/docs/api/interfaces/FindingAssessment)
