---
title: AnswerValidationReport
---

# Interface: AnswerValidationReport

Defined in: [src/answer-validation/types.ts:282](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L282)

Cloneable decision record. It contains no candidate or artifact payload.

## Properties

### candidateDigest?

> `readonly` `optional` **candidateDigest?**: `string`

Defined in: [src/answer-validation/types.ts:308](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L308)

SHA-256 of the exact canonical JSON content considered for delivery.

***

### checked

> `readonly` **checked**: `number`

Defined in: [src/answer-validation/types.ts:300](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L300)

***

### checks

> `readonly` **checks**: readonly [`AnswerCheck`](/docs/api/interfaces/AnswerCheck)[]

Defined in: [src/answer-validation/types.ts:304](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L304)

***

### delivery?

> `readonly` `optional` **delivery?**: `"as-checked"` \| `"recorded"` \| `"fallback"`

Defined in: [src/answer-validation/types.ts:316](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L316)

Runtime delivery authorization for a composed negative; never a verification verdict.

***

### failed

> `readonly` **failed**: `number`

Defined in: [src/answer-validation/types.ts:301](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L301)

***

### mode

> `readonly` **mode**: `"enforce"` \| `"observe"`

Defined in: [src/answer-validation/types.ts:289](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L289)

***

### notApplicable

> `readonly` **notApplicable**: `number`

Defined in: [src/answer-validation/types.ts:303](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L303)

***

### reason?

> `readonly` `optional` **reason?**: `string`

Defined in: [src/answer-validation/types.ts:306](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L306)

Why the report is `unverified`, or what a `failed` one could not reach as well.

***

### resolvedRefs

> `readonly` **resolvedRefs**: readonly `string`[]

Defined in: [src/answer-validation/types.ts:310](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L310)

Successfully resolved refs, distinct, not a count of semantic comparisons.

***

### schemaAccepted

> `readonly` **schemaAccepted**: `boolean`

Defined in: [src/answer-validation/types.ts:314](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L314)

The schema parser accepted and its output is a lossless canonical JSON value.

***

### status

> `readonly` **status**: `"unverified"` \| `"failed"` \| `"passed"`

Defined in: [src/answer-validation/types.ts:299](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L299)

`passed`: at least one comparison ran, and none failed or was unreachable.
`failed`: a comparison found the answer wrong — even beside `unreachable`
rows, which `reason` then still names (`unreachable-checks`). An agent row
(`agentChecks`) that found a contradiction makes the report `failed` even
when your validator did not finish; `reason` says so (`validator-error`).
`unverified`: no verdict could be reached (nothing compared, a check that
could not run or did not finish); `reason` says why.

***

### toolFieldSource?

> `readonly` `optional` **toolFieldSource?**: `"served"` \| `"host-read"` \| `"parent-read"`

Defined in: [src/answer-validation/types.ts:286](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L286)

Source selected by toolFieldVerification. A host or parent reading is
host-attested. A served comparison requires the provider request.
Check the individual rows for outcomes. Older reports have no label.

***

### unreachable

> `readonly` **unreachable**: `number`

Defined in: [src/answer-validation/types.ts:302](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L302)

***

### unverifiedRequiredPaths?

> `readonly` `optional` **unverifiedRequiredPaths?**: readonly `string`[]

Defined in: [src/answer-validation/types.ts:312](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L312)

Declared candidate fields that were missing or did not get a comparison.

***

### validatorId

> `readonly` **validatorId**: `string`

Defined in: [src/answer-validation/types.ts:287](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L287)

***

### validatorVersion

> `readonly` **validatorVersion**: `string`

Defined in: [src/answer-validation/types.ts:288](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L288)
