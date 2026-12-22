---
title: AnswerValidationReport
---

# Interface: AnswerValidationReport

Defined in: [src/answer-validation/types.ts:298](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L298)

Cloneable decision record. It contains no candidate or artifact payload.

## Properties

### candidateDigest?

> `readonly` `optional` **candidateDigest?**: `string`

Defined in: [src/answer-validation/types.ts:367](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L367)

SHA-256 of the exact canonical JSON content considered for delivery.

***

### checked

> `readonly` **checked**: `number`

Defined in: [src/answer-validation/types.ts:354](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L354)

***

### checks

> `readonly` **checks**: readonly [`AnswerCheck`](/docs/api/interfaces/AnswerCheck) & `object` & `object`[]

Defined in: [src/answer-validation/types.ts:359](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L359)

Only the library adds a support source, after a passing enforced field comparison.

***

### comparisons?

> `readonly` `optional` **comparisons?**: `DraftComparisons`

Defined in: [src/answer-validation/types.ts:300](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L300)

Bounded value paths of the original draft. Absent on earlier records.

***

### delivery?

> `readonly` `optional` **delivery?**: `"as-checked"` \| `"recorded"` \| `"fallback"`

Defined in: [src/answer-validation/types.ts:375](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L375)

Runtime delivery authorization for a composed negative; never a verification verdict.

***

### failed

> `readonly` **failed**: `number`

Defined in: [src/answer-validation/types.ts:355](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L355)

***

### mode

> `readonly` **mode**: `"enforce"` \| `"observe"`

Defined in: [src/answer-validation/types.ts:342](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L342)

***

### notApplicable

> `readonly` **notApplicable**: `number`

Defined in: [src/answer-validation/types.ts:357](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L357)

***

### parserHistory?

> `readonly` `optional` **parserHistory?**: `object`

Defined in: [src/answer-validation/types.ts:307](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L307)

Diagnostic comparison between the schema input and parsed answer for
this successful output attempt. Each zero-based index names a row of
`checks`. No answer values are recorded. Missing history or a missing
field leaves the comparison unknown, including on older recordings.

#### attempt

> `readonly` **attempt**: `number`

One-based attempt number in the run's outputAttempts.

#### fields

> `readonly` **fields**: readonly `object`[]

***

### reason?

> `readonly` `optional` **reason?**: `string`

Defined in: [src/answer-validation/types.ts:365](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L365)

Why the report is `unverified`, or what a `failed` one could not reach as well.

***

### requestedFacts?

> `readonly` `optional` **requestedFacts?**: `object`

Defined in: [src/answer-validation/types.ts:317](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L317)

Independent of validator success. A partial or provisional report cannot
earn Known even if every comparison made by the validator passed.

#### bindingDigest?

> `readonly` `optional` **bindingDigest?**: `string`

Binds the role and identity of each retained comparison to this candidate.
An integrity check for replay, never a substitute for trusted storage.

#### count

> `readonly` **count**: `number`

Number of fields the source listed, including ones with no comparison.

#### items

> `readonly` **items**: readonly `object`[]

#### source

> `readonly` **source**: `"app"` \| `"user-confirmed"` \| `"model-proposed"`

#### status

> `readonly` **status**: `"partial"` \| `"covered"` \| `"provisional"`

#### targetCheckIndices?

> `readonly` `optional` **targetCheckIndices?**: readonly `number`[]

Native checks shared by the covered fields of a targeted served result.

***

### resolvedRefs

> `readonly` **resolvedRefs**: readonly `string`[]

Defined in: [src/answer-validation/types.ts:369](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L369)

Successfully resolved refs, distinct, not a count of semantic comparisons.

***

### schemaAccepted

> `readonly` **schemaAccepted**: `boolean`

Defined in: [src/answer-validation/types.ts:373](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L373)

The schema parser accepted and its output is a lossless canonical JSON value.

***

### searchCoverage?

> `readonly` `optional` **searchCoverage?**: \{ `bindingDigest`: `string`; `coverageIndex`: `number`; `fields`: readonly `object`[]; \} \| `null`

Defined in: [src/answer-validation/types.ts:325](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L325)

Zero-based links into this run's coverage and comparisons. Missing
place names come only from the app's confirmed, displayable question.
Null means an enrolled search could not bind a unique coverage row.
A missing link is never a reason to waive a recorded gap.

***

### searchEnrolled?

> `readonly` `optional` **searchEnrolled?**: `true`

Defined in: [src/answer-validation/types.ts:320](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L320)

The validator required search evidence. Survives a missing or
redacted coverage link, including on failed and unverified reports.

***

### status

> `readonly` **status**: `"unverified"` \| `"failed"` \| `"passed"`

Defined in: [src/answer-validation/types.ts:353](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L353)

`passed` means at least one check ran and none failed or was unreachable.
A passing shape check alone cannot establish support for an answer.
`failed`: a comparison found the answer wrong — even beside `unreachable`
rows, which `reason` then still names (`unreachable-checks`). An agent row
(`agentChecks`) that found a contradiction makes the report `failed` even
when your validator did not finish; `reason` says so (`validator-error`).
`unverified`: no verdict could be reached (nothing compared, a check that
could not run or did not finish); `reason` says why.

***

### toolFieldSource?

> `readonly` `optional` **toolFieldSource?**: `"served"` \| `"host-read"` \| `"parent-read"`

Defined in: [src/answer-validation/types.ts:339](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L339)

Source selected by toolFieldVerification. A host or parent reading is
host-attested. A served comparison requires the provider request.
Check the individual rows for outcomes. Older reports have no label.

***

### unreachable

> `readonly` **unreachable**: `number`

Defined in: [src/answer-validation/types.ts:356](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L356)

***

### unverifiedRequiredPaths?

> `readonly` `optional` **unverifiedRequiredPaths?**: readonly `string`[]

Defined in: [src/answer-validation/types.ts:371](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L371)

Declared candidate fields that were missing or did not get a comparison.

***

### validatorId

> `readonly` **validatorId**: `string`

Defined in: [src/answer-validation/types.ts:340](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L340)

***

### validatorVersion

> `readonly` **validatorVersion**: `string`

Defined in: [src/answer-validation/types.ts:341](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L341)
