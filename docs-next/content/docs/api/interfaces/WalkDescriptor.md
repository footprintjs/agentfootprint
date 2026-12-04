---
title: WalkDescriptor
---

# Interface: WalkDescriptor

Defined in: [src/core/runbook/types.ts:265](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L265)

The recorded-walk descriptor — ALWAYS on the spine. The walk itself ships
as an artifact ticket (`ref`), never as bytes in the envelope; with no
store attached (or a failed mint) the descriptor still states its
counters and the `note` names why there is no ticket — a missing walk must
never be mistaken for a short run.

## Properties

### complete

> `readonly` **complete**: `boolean`

Defined in: [src/core/runbook/types.ts:282](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L282)

***

### kind?

> `readonly` `optional` **kind?**: `string`

Defined in: [src/core/runbook/types.ts:270](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L270)

The artifact kind (`'recording/chart-walk'`). Present with `ref`.

***

### note

> `readonly` **note**: `string`

Defined in: [src/core/runbook/types.ts:291](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L291)

The human sentence: what the walk is, and (when projected) what the
 control-flow projection kept and dropped, or why there is no ticket.

***

### projection

> `readonly` **projection**: `"full"` \| `"control-flow"`

Defined in: [src/core/runbook/types.ts:279](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L279)

`'full'` — every narrative entry fit under the cap; `'control-flow'` —
 it did not, and the stages/forks/subflows/decisions survived while the
 per-key reads and writes were dropped.

***

### recording\_bytes?

> `readonly` `optional` **recording\_bytes?**: `number`

Defined in: [src/core/runbook/types.ts:313](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L313)

The recording's size in bytes. Present on the SUCCESS path (the store's
own measurement) AND on the over-size refusal (what it measured, beside
the ceiling it broke) — the one number that makes a size decision
checkable instead of mysterious.

***

### recording\_kind?

> `readonly` `optional` **recording\_kind?**: `string`

Defined in: [src/core/runbook/types.ts:306](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L306)

The recording's artifact kind (`'recording/run'`). Present with
 `recording_ref`.

***

### recording\_note?

> `readonly` `optional` **recording\_note?**: `string`

Defined in: [src/core/runbook/types.ts:320](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L320)

The human sentence about the recording: what a filed one CONTAINS beyond
the walk's row projection, or the named reason there is no
`recording_ref`. Present whenever a recording was asked for — silence is
not an allowed answer to "why is the ref missing".

***

### recording\_ref?

> `readonly` `optional` **recording\_ref?**: `string`

Defined in: [src/core/runbook/types.ts:303](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L303)

The claim-ticket ref of the inner chart's own `{ snapshot, events,
structure }` recording — what the lens/explainable-UI flow components
mount to draw this walk as the flowchart it ran. Absent when the mint was
refused or failed; `recording_note` says which, and never stays silent.

***

### ref?

> `readonly` `optional` **ref?**: `string`

Defined in: [src/core/runbook/types.ts:268](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L268)

The claim-ticket ref of the minted walk artifact. Absent when no store
 is attached or the mint failed — `note` says which.

***

### rows

> `readonly` **rows**: `number`

Defined in: [src/core/runbook/types.ts:272](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L272)

Rows in the minted artifact.

***

### shown

> `readonly` **shown**: `number`

Defined in: [src/core/runbook/types.ts:280](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L280)

***

### steps\_executed

> `readonly` **steps\_executed**: `number`

Defined in: [src/core/runbook/types.ts:275](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L275)

Total execution steps the narrative recorder counted — spans isolated
 subflow logs, which the root commit log cannot.

***

### total

> `readonly` **total**: `number`

Defined in: [src/core/runbook/types.ts:281](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L281)

***

### walk\_segment

> `readonly` **walk\_segment**: `"full"` \| `"pre-pause"` \| `"post-resume"`

Defined in: [src/core/runbook/types.ts:288](https://github.com/footprintjs/agentfootprint/blob/main/src/core/runbook/types.ts#L288)

Which segment this walk covers. `'full'` for an uninterrupted run.
The recorders start empty on a fresh executor resumed through nested
approval. Its walk says `'post-resume'` and counts only that segment.
