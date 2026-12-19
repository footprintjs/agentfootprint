---
title: AnswerCheck
---

# Interface: AnswerCheck

Defined in: [src/answer-validation/types.ts:7](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L7)

One named obligation. Only checked-pass/checked-fail count as checks run.

## Properties

### disposition

> `readonly` **disposition**: `Disposition`

Defined in: [src/answer-validation/types.ts:9](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L9)

***

### evidenceRefs?

> `readonly` `optional` **evidenceRefs?**: readonly `string`[]

Defined in: [src/answer-validation/types.ts:18](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L18)

Must have resolved through this validation's artifact capability.

***

### id

> `readonly` **id**: `string`

Defined in: [src/answer-validation/types.ts:8](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L8)

***

### iteration?

> `readonly` `optional` **iteration?**: `number`

Defined in: [src/answer-validation/types.ts:32](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L32)

The iteration in which that call ran.

***

### lookup?

> `readonly` `optional` **lookup?**: `"no-match"`

Defined in: [src/answer-validation/types.ts:13](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L13)

With requestedFacts only, the host positively attests a completed
search found no matching record. Requires an exact not-applicable row
for a named lookup. A missing result is not a no-match attestation.

***

### path?

> `readonly` `optional` **path?**: `string`

Defined in: [src/answer-validation/types.ts:16](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L16)

***

### reason?

> `readonly` `optional` **reason?**: `string`

Defined in: [src/answer-validation/types.ts:15](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L15)

Short diagnostic data, never interpreted as an instruction.

***

### toolCallId?

> `readonly` `optional` **toolCallId?**: `string`

Defined in: [src/answer-validation/types.ts:30](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L30)

Which occurrence returned an overclaim, when known to the library.

***

### tools?

> `readonly` `optional` **tools?**: readonly `string`[]

Defined in: [src/answer-validation/types.ts:28](https://github.com/footprintjs/agentfootprint/blob/main/src/answer-validation/types.ts#L28)

The registered names of the tools a LIBRARY row is about: present only on a
`.negativeClaims()` row (`agent:negative-claims:…`) that names one, beside its
code in `reason` — the tools whose reads a typed negative cited, or the tool
whose refusal said more than it read (`reason: 'declaration-overclaimed'`).
Names only, never a value.
An app validator's row never carries it: its rows are read as `id`,
`disposition`, `reason`, `path` and `evidenceRefs` only.
